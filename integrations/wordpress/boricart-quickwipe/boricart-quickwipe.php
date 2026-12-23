<?php
/**
 * Plugin Name:       Boricart QuickWipe CRM Bridge
 * Description:       Staging-safe server-to-server bridge linking the QuickWipe pack landing page (shopatboricart.com.ng/shoe-wipes-pack/) to the Boricart CRM with consent-based abandoned-cart recovery. Private staging mode is enabled by default and cannot contact live APIs.
 * Version:           0.1.0-pilot
 * Author:            Boricart Engineering
 * Requires at least: 6.0
 * Requires PHP:      8.0
 * License:           Proprietary
 *
 * SECURITY CONTRACT:
 * - Private staging mode is ON by default (cannot contact live boricart.com.ng / shopatboricart.com.ng APIs).
 * - HMAC signing secret is read strictly from server constant BORICART_QUICKWIPE_WEBHOOK_SECRET
 *   or environment variable SHOPATBORICART_WEBHOOK_SECRET. Never stored in wp_options, HTML, or JS.
 * - Fixed server-side package prices & approved endpoint allowlist (browser cannot override URL or prices).
 * - Separate General Marketplace Shoe Wipes single-unit price on boricart.com.ng is untouched.
 * - Lagos, FCT - Abuja, and Port Harcourt (Rivers) ONLY receive full Pay on Delivery.
 *   All other locations require a deposit (amount unknown / null — never invented or auto-charged).
 * - Zero live pixels, SMS, WhatsApp, email notifications, or fulfillment triggers in staging/testing mode.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class Boricart_QuickWipe_Bridge {

	const VERSION             = '0.1.0-pilot';
	const REST_NAMESPACE      = 'boricart-qw/v1';
	const NONCE_ACTION        = 'boricart_qw_form';
	const SOURCE_DOMAIN       = 'shopatboricart.com.ng';
	const EXTERNAL_OFFER_KEY  = 'quickwipe-premium-packs';
	const PILOT_PRODUCT_ID    = 'pilot-quickwipe';
	const PILOT_PRODUCT_SLUG  = 'quickwipe-pilot-packs';
	const PILOT_PRODUCT_NAME  = 'QuickWipe Shoe Wipes';
	const CURRENCY            = 'NGN';
	const CONSENT_VERSION     = 'v1-2026-12';
	const CONSENT_TEXT        = 'Yes, Boricart may contact me once manually on WhatsApp/phone about this unfinished QuickWipe checkout. I can opt out anytime.';
	const MIN_FILL_SECONDS    = 2;
	const REQUEST_TIMEOUT_SEC = 12;

	/**
	 * Fixed server-side QuickWipe pack offers (authoritative; matches server/quickwipePilot.ts).
	 * Preserves the separate general marketplace Shoe Wipes single price on boricart.com.ng.
	 */
	public static function get_packages(): array {
		return array(
			'qw-5-packs'  => array(
				'packageId' => 'qw-5-packs',
				'title'     => 'QuickWipe 5 Packs',
				'packs'     => 5,
				'priceNgn'  => 22000,
			),
			'qw-10-packs' => array(
				'packageId' => 'qw-10-packs',
				'title'     => 'QuickWipe 10 Packs',
				'packs'     => 10,
				'priceNgn'  => 32000,
			),
			'qw-20-packs' => array(
				'packageId' => 'qw-20-packs',
				'title'     => 'QuickWipe 20 Packs',
				'packs'     => 20,
				'priceNgn'  => 42000,
			),
		);
	}

	/**
	 * Full Nigerian state list accepted by Boricart CRM backend.
	 */
	public static function get_nigerian_states(): array {
		return array(
			'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue',
			'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu',
			'FCT - Abuja', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina',
			'Kebbi', 'Kogi', 'Kwara', 'Lagos', 'Nasarawa', 'Niger', 'Ogun', 'Ondo',
			'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara',
		);
	}

	/**
	 * Runtime mode config sourced strictly from wp-config.php constants / server env vars.
	 * Defaults fail CLOSED to private staging mode with live calls disabled.
	 */
	public static function get_config(): array {
		$mode = defined( 'BORICART_QUICKWIPE_MODE' )
			? strtolower( trim( (string) BORICART_QUICKWIPE_MODE ) )
			: 'staging';

		if ( 'live' !== $mode ) {
			$mode = 'staging';
		}

		$allow_live = defined( 'BORICART_QUICKWIPE_ALLOW_LIVE' )
			? ( true === BORICART_QUICKWIPE_ALLOW_LIVE )
			: false;

		$testing = defined( 'BORICART_QUICKWIPE_TESTING' )
			? ( false !== BORICART_QUICKWIPE_TESTING )
			: true;

		if ( 'staging' === $mode || ! $allow_live ) {
			$mode    = 'staging';
			$testing = true;
		}

		$api_base = defined( 'BORICART_QUICKWIPE_API_BASE_URL' )
			? untrailingslashit( trim( (string) BORICART_QUICKWIPE_API_BASE_URL ) )
			: '';

		$secret = '';
		if ( defined( 'BORICART_QUICKWIPE_WEBHOOK_SECRET' ) ) {
			$secret = trim( (string) BORICART_QUICKWIPE_WEBHOOK_SECRET );
		} elseif ( false !== getenv( 'SHOPATBORICART_WEBHOOK_SECRET' ) ) {
			$secret = trim( (string) getenv( 'SHOPATBORICART_WEBHOOK_SECRET' ) );
		}

		$allowed_hosts = array();
		if ( defined( 'BORICART_QUICKWIPE_ALLOWED_HOSTS' ) && is_array( BORICART_QUICKWIPE_ALLOWED_HOSTS ) ) {
			foreach ( BORICART_QUICKWIPE_ALLOWED_HOSTS as $h ) {
				$clean_h = strtolower( trim( (string) $h ) );
				if ( '' !== $clean_h ) {
					$allowed_hosts[] = $clean_h;
				}
			}
		}

		return array(
			'mode'          => $mode,
			'allow_live'    => $allow_live,
			'testing'       => $testing,
			'api_base'      => $api_base,
			'secret'        => $secret,
			'allowed_hosts' => $allowed_hosts,
		);
	}

	/**
	 * Validates the configured server-side Boricart endpoint against strict mode & host guardrails.
	 * In staging mode: strictly BLOCKS live production domains so tests cannot touch live APIs.
	 * In live mode: strictly requires HTTPS + explicit host match against approved production hosts.
	 */
	public static function resolve_approved_endpoint( string $path ): WP_Error|string {
		$cfg = self::get_config();

		if ( '' === $cfg['api_base'] ) {
			return new WP_Error(
				'boricart_endpoint_missing',
				'Boricart API endpoint is not configured on this server.',
				array( 'status' => 503 )
			);
		}

		$parsed = wp_parse_url( $cfg['api_base'] );
		if ( ! is_array( $parsed ) || empty( $parsed['scheme'] ) || empty( $parsed['host'] ) ) {
			return new WP_Error(
				'boricart_endpoint_invalid',
				'Configured Boricart API endpoint is invalid.',
				array( 'status' => 503 )
			);
		}

		$scheme = strtolower( (string) $parsed['scheme'] );
		$host   = strtolower( (string) $parsed['host'] );

		// Never allow cloud metadata or non-http(s) schemes.
		if ( ! in_array( $scheme, array( 'http', 'https' ), true ) ) {
			return new WP_Error(
				'boricart_scheme_blocked',
				'Endpoint scheme is not allowed.',
				array( 'status' => 503 )
			);
		}
		if ( in_array( $host, array( '169.254.169.254', 'metadata.google.internal' ), true ) ) {
			return new WP_Error(
				'boricart_host_blocked',
				'Endpoint host is blocked.',
				array( 'status' => 503 )
			);
		}

		$live_hosts = array(
			'boricart.com.ng',
			'www.boricart.com.ng',
			'api.boricart.com.ng',
			'shopatboricart.com.ng',
			'www.shopatboricart.com.ng',
		);

		if ( 'staging' === $cfg['mode'] ) {
			// Private staging mode can NEVER hit live production domains.
			if ( in_array( $host, $live_hosts, true ) ) {
				return new WP_Error(
					'boricart_live_blocked_in_staging',
					'Live Boricart API access is blocked while private staging mode is active.',
					array( 'status' => 503 )
				);
			}

			$staging_allowlist = ! empty( $cfg['allowed_hosts'] )
				? $cfg['allowed_hosts']
				: array( '127.0.0.1', 'localhost' );

			if ( ! in_array( $host, $staging_allowlist, true ) ) {
				return new WP_Error(
					'boricart_staging_host_unapproved',
					'Endpoint host is not in the approved staging allowlist.',
					array( 'status' => 503 )
				);
			}
		} else {
			if ( 'https' !== $scheme ) {
				return new WP_Error(
					'boricart_https_required',
					'HTTPS is mandatory for live Boricart CRM intake.',
					array( 'status' => 503 )
				);
			}
			$live_allowlist = ! empty( $cfg['allowed_hosts'] )
				? $cfg['allowed_hosts']
				: array( 'api.boricart.com.ng', 'boricart.com.ng', 'www.boricart.com.ng' );

			if ( ! in_array( $host, $live_allowlist, true ) ) {
				return new WP_Error(
					'boricart_live_host_unapproved',
					'Endpoint host is not in the approved live allowlist.',
					array( 'status' => 503 )
				);
			}
		}

		$clean_path = '/' . ltrim( $path, '/' );
		return $cfg['api_base'] . $clean_path;
	}

	/**
	 * Strict POD eligibility rule:
	 * ONLY Lagos, FCT - Abuja, and Port Harcourt (within Rivers State) qualify for full Pay on Delivery.
	 * Towns outside Port Harcourt in Rivers (e.g., Bonny, Bori, Ahoada, Omoku) require a deposit (amount unknown / null).
	 */
	public static function is_full_pod_eligible( string $state, string $city ): bool {
		$clean_state = trim( $state );
		if ( in_array( $clean_state, array( 'Lagos', 'FCT - Abuja' ), true ) ) {
			return true;
		}
		if ( 'Rivers' === $clean_state ) {
			$clean_city = strtolower( trim( $city ) );
			if ( '' === $clean_city ) {
				return false;
			}
			return (bool) preg_match( '/^(port[\s-]*harcourt(\s+city)?|ph|phc)$|\bport[\s-]*harcourt\b/i', $clean_city );
		}
		return false;
	}

	/**
	 * Builds canonical HMAC-SHA256 signature matching server/signedIntake.ts.
	 */
	public static function compute_signature( string $secret, string $timestamp, string $nonce, string $raw_body ): string {
		$payload = $timestamp . '.' . $nonce . '.' . $raw_body;
		return 'sha256=' . hash_hmac( 'sha256', $payload, $secret );
	}

	/**
	 * Generates a CSPRNG replay nonce (32 hex chars, satisfies /^[A-Za-z0-9_-]{16,128}$/).
	 */
	public static function generate_nonce(): string {
		return bin2hex( random_bytes( 16 ) );
	}

	public static function boot(): void {
		add_shortcode( 'boricart_quickwipe_form', array( __CLASS__, 'render_shortcode' ) );
		add_action( 'rest_api_init', array( __CLASS__, 'register_rest_routes' ) );
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'register_assets' ) );
		add_action( 'admin_menu', array( __CLASS__, 'register_admin_status_page' ) );
	}

	public static function register_assets(): void {
		$base_url = plugin_dir_url( __FILE__ );
		wp_register_style(
			'boricart-quickwipe-css',
			$base_url . 'assets/quickwipe-form.css',
			array(),
			self::VERSION
		);
		wp_register_script(
			'boricart-quickwipe-js',
			$base_url . 'assets/quickwipe-form.js',
			array(),
			self::VERSION,
			true
		);
	}

	/**
	 * Read-only admin status page (never displays or saves secret values).
	 */
	public static function register_admin_status_page(): void {
		add_options_page(
			'Boricart QuickWipe Bridge',
			'QuickWipe CRM Bridge',
			'manage_options',
			'boricart-quickwipe-bridge',
			array( __CLASS__, 'render_admin_status_page' )
		);
	}

	public static function render_admin_status_page(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		$cfg            = self::get_config();
		$secret_present = '' !== $cfg['secret'];
		$endpoint_check = self::resolve_approved_endpoint( '/api/integrations/shopatboricart/orders' );
		?>
		<div class="wrap">
			<h1>Boricart QuickWipe CRM Bridge (v<?php echo esc_html( self::VERSION ); ?>)</h1>
			<p>Configuration is read-only from <code>wp-config.php</code> constants or server environment variables. No secrets are stored in WordPress options.</p>
			<table class="widefat striped" style="max-width:720px;">
				<tbody>
					<tr><th>Active Mode</th><td><strong><?php echo esc_html( strtoupper( $cfg['mode'] ) ); ?></strong></td></tr>
					<tr><th>Live API Calls Allowed</th><td><?php echo $cfg['allow_live'] ? 'YES' : 'NO (staging-locked)'; ?></td></tr>
					<tr><th>Testing Mode (Pixels/Notifications Off)</th><td><?php echo $cfg['testing'] ? 'YES (disabled)' : 'NO'; ?></td></tr>
					<tr><th>Signing Secret Configured</th><td><?php echo $secret_present ? 'Configured (hidden)' : 'Missing (fail closed)'; ?></td></tr>
					<tr><th>Endpoint Guard Status</th><td><?php echo is_wp_error( $endpoint_check ) ? esc_html( $endpoint_check->get_error_message() ) : 'Approved target configured'; ?></td></tr>
					<tr><th>Shortcode</th><td><code>[boricart_quickwipe_form]</code></td></tr>
				</tbody>
			</table>
		</div>
		<?php
	}

	public static function register_rest_routes(): void {
		register_rest_route(
			self::REST_NAMESPACE,
			'/order',
			array(
				'methods'             => 'POST',
				'callback'            => array( __CLASS__, 'handle_order_submission' ),
				'permission_callback' => array( __CLASS__, 'verify_public_csrf_and_origin' ),
			)
		);

		register_rest_route(
			self::REST_NAMESPACE,
			'/abandoned',
			array(
				'methods'             => 'POST',
				'callback'            => array( __CLASS__, 'handle_abandoned_capture' ),
				'permission_callback' => array( __CLASS__, 'verify_public_csrf_and_origin' ),
			)
		);

		register_rest_route(
			self::REST_NAMESPACE,
			'/opt-out',
			array(
				'methods'             => 'POST',
				'callback'            => array( __CLASS__, 'handle_abandoned_opt_out' ),
				'permission_callback' => array( __CLASS__, 'verify_public_csrf_and_origin' ),
			)
		);
	}

	/**
	 * Verifies WordPress CSRF nonce and same-origin header when present.
	 */
	public static function verify_public_csrf_and_origin( WP_REST_Request $request ): bool|WP_Error {
		$nonce = (string) $request->get_header( 'x-wp-nonce' );
		if ( ! $nonce || ! wp_verify_nonce( $nonce, self::NONCE_ACTION ) ) {
			return new WP_Error(
				'boricart_invalid_nonce',
				'Security token expired or invalid. Please refresh the page and try again.',
				array( 'status' => 403 )
			);
		}

		$origin = (string) $request->get_header( 'origin' );
		if ( '' !== $origin ) {
			$origin_host = strtolower( (string) wp_parse_url( $origin, PHP_URL_HOST ) );
			$site_host   = strtolower( (string) wp_parse_url( home_url(), PHP_URL_HOST ) );
			if ( '' === $origin_host || $origin_host !== $site_host ) {
				return new WP_Error(
					'boricart_invalid_origin',
					'Cross-origin form submission rejected.',
					array( 'status' => 403 )
				);
			}
		}

		return true;
	}

	private static function get_client_ip(): string {
		$ip = isset( $_SERVER['REMOTE_ADDR'] ) ? (string) $_SERVER['REMOTE_ADDR'] : 'unknown';
		return sanitize_text_field( $ip );
	}

	/**
	 * Simple WordPress transient sliding counter rate limit.
	 */
	private static function check_rate_limit( string $bucket, int $max_requests, int $window_seconds ): bool {
		$key   = 'bqw_rl_' . substr( hash( 'sha256', $bucket ), 0, 24 );
		$count = (int) get_transient( $key );
		if ( $count >= $max_requests ) {
			return false;
		}
		set_transient( $key, $count + 1, $window_seconds );
		return true;
	}

	private static function normalize_phone( string $raw ): string {
		$cleaned = preg_replace( '/[^\d+\-\s()]/', '', trim( $raw ) );
		$digits  = preg_replace( '/\D/', '', (string) $cleaned );
		if ( strlen( (string) $digits ) < 10 || strlen( (string) $digits ) > 15 ) {
			return '';
		}
		return substr( (string) $cleaned, 0, 40 );
	}

	private static function sanitize_external_order_id( string $raw ): string {
		$clean = trim( $raw );
		if ( ! preg_match( '/^[A-Za-z0-9._:-]{8,96}$/', $clean ) ) {
			return '';
		}
		return $clean;
	}

	/**
	 * Handles server-to-server signed order submission with retry preserving externalOrderId + fresh nonce.
	 */
	public static function handle_order_submission( WP_REST_Request $request ): WP_REST_Response {
		$cfg = self::get_config();
		$ip  = self::get_client_ip();

		if ( ! self::check_rate_limit( 'order_ip:' . $ip, 15, 600 ) ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => 'Too many attempts. Please wait a few minutes.' ),
				429
			);
		}

		$body = $request->get_json_params();
		if ( ! is_array( $body ) ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => 'Invalid request payload.' ),
				400
			);
		}

		// Honeypot anti-spam trap.
		if ( ! empty( $body['website_url'] ) ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => 'Submission rejected.' ),
				400
			);
		}

		// Minimum form fill-time anti-bot check.
		$rendered_at = isset( $body['formRenderedAt'] ) ? (int) $body['formRenderedAt'] : 0;
		if ( $rendered_at > 0 && ( time() - $rendered_at ) < self::MIN_FILL_SECONDS ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => 'Please review your details before submitting.' ),
				400
			);
		}

		$packages   = self::get_packages();
		$package_id = isset( $body['packageId'] ) ? sanitize_text_field( (string) $body['packageId'] ) : '';
		if ( ! isset( $packages[ $package_id ] ) ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => 'Please select a valid QuickWipe pack offer.' ),
				400
			);
		}
		$offer = $packages[ $package_id ];

		$quantity = isset( $body['quantity'] ) ? (int) $body['quantity'] : 1;
		if ( $quantity < 1 || $quantity > 10 ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => 'Quantity must be between 1 and 10.' ),
				400
			);
		}

		$customer_name    = sanitize_text_field( (string) ( $body['customerName'] ?? '' ) );
		$phone            = self::normalize_phone( (string) ( $body['phone'] ?? '' ) );
		$whatsapp_raw     = (string) ( $body['whatsappNumber'] ?? '' );
		$whatsapp_number  = '' !== trim( $whatsapp_raw ) ? self::normalize_phone( $whatsapp_raw ) : '';
		$state            = sanitize_text_field( (string) ( $body['state'] ?? '' ) );
		$city             = sanitize_text_field( (string) ( $body['city'] ?? '' ) );
		$delivery_address = sanitize_textarea_field( (string) ( $body['deliveryAddress'] ?? '' ) );
		$notes            = sanitize_textarea_field( (string) ( $body['notes'] ?? '' ) );
		$external_id      = self::sanitize_external_order_id( (string) ( $body['externalOrderId'] ?? '' ) );

		if ( strlen( $customer_name ) < 3 || '' === $phone ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => 'Please enter your full name and a valid phone number.' ),
				400
			);
		}
		if ( ! in_array( $state, self::get_nigerian_states(), true ) || strlen( $city ) < 2 || strlen( $delivery_address ) < 8 ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => 'Please provide a valid state, city/LGA, and street delivery address.' ),
				400
			);
		}
		if ( '' === $external_id ) {
			$external_id = 'WP-QW-' . gmdate( 'YmdHis' ) . '-' . substr( bin2hex( random_bytes( 6 ) ), 0, 12 );
		}

		if ( ! self::check_rate_limit( 'order_phone:' . hash( 'sha256', $phone ), 8, 900 ) ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => 'Recent order attempt already received for this number.' ),
				429
			);
		}

		// Fail closed if staging endpoint or server secret is missing / unapproved.
		$endpoint = self::resolve_approved_endpoint( '/api/integrations/shopatboricart/orders' );
		if ( is_wp_error( $endpoint ) ) {
			return new WP_REST_Response(
				array(
					'success' => false,
					'code'    => $endpoint->get_error_code(),
					'error'   => $endpoint->get_error_message(),
				),
				503
			);
		}
		if ( '' === $cfg['secret'] ) {
			return new WP_REST_Response(
				array(
					'success' => false,
					'code'    => 'boricart_secret_missing',
					'error'   => 'Server signing secret is not configured. Order was not sent.',
				),
				503
			);
		}

		// Authoritative server-calculated amount (ignores any client price/currency/total fields).
		$subtotal = $offer['priceNgn'] * $quantity;
		$payload  = array(
			'externalOrderId' => $external_id,
			'customerName'    => substr( $customer_name, 0, 150 ),
			'phone'           => $phone,
			'state'           => $state,
			'city'            => substr( $city, 0, 120 ),
			'deliveryAddress' => substr( $delivery_address, 0, 500 ),
			'currency'        => self::CURRENCY,
			'subtotal'        => $subtotal,
			'deliveryFee'     => 0,
			'totalAmount'     => $subtotal,
			'items'           => array(
				array(
					'externalOfferKey' => self::EXTERNAL_OFFER_KEY,
					'packageId'        => $offer['packageId'],
					'quantity'         => $quantity,
					'price'            => $offer['priceNgn'],
				),
			),
			'utmSource'       => sanitize_text_field( substr( (string) ( $body['utmSource'] ?? '' ), 0, 120 ) ),
			'utmMedium'       => sanitize_text_field( substr( (string) ( $body['utmMedium'] ?? '' ), 0, 120 ) ),
			'utmCampaign'     => sanitize_text_field( substr( (string) ( $body['utmCampaign'] ?? '' ), 0, 120 ) ),
			'utmContent'      => sanitize_text_field( substr( (string) ( $body['utmContent'] ?? '' ), 0, 120 ) ),
			'fbclid'          => sanitize_text_field( substr( (string) ( $body['fbclid'] ?? '' ), 0, 200 ) ),
			'ttclid'          => sanitize_text_field( substr( (string) ( $body['ttclid'] ?? '' ), 0, 200 ) ),
			'gclid'           => sanitize_text_field( substr( (string) ( $body['gclid'] ?? '' ), 0, 200 ) ),
		);
		if ( '' !== $whatsapp_number ) {
			$payload['whatsappNumber'] = $whatsapp_number;
		}
		if ( '' !== $notes ) {
			$payload['notes'] = substr( $notes, 0, 700 );
		}

		$raw_body = wp_json_encode( $payload );
		if ( false === $raw_body ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => 'Could not encode order payload.' ),
				500
			);
		}

		// Retry up to 2 total attempts using the SAME externalOrderId and a FRESH nonce/timestamp/signature.
		$max_attempts = 2;
		$last_status  = 503;
		$last_error   = 'Order service unavailable. Please retry safely.';

		for ( $attempt = 1; $attempt <= $max_attempts; $attempt++ ) {
			$timestamp = (string) time();
			$nonce     = self::generate_nonce();
			$signature = self::compute_signature( $cfg['secret'], $timestamp, $nonce, $raw_body );

			$response = wp_remote_post(
				$endpoint,
				array(
					'timeout'     => self::REQUEST_TIMEOUT_SEC,
					'redirection' => 0,
					'headers'     => array(
						'Content-Type'         => 'application/json',
						'X-Boricart-Source'    => self::SOURCE_DOMAIN,
						'X-Boricart-Timestamp' => $timestamp,
						'X-Boricart-Nonce'     => $nonce,
						'X-Boricart-Signature' => $signature,
						'Idempotency-Key'      => 'ext:' . $external_id,
					),
					'body'        => $raw_body,
				)
			);

			if ( is_wp_error( $response ) ) {
				$last_status = 503;
				$last_error  = 'Connection to Boricart staging server failed. You can safely retry.';
				continue;
			}

			$http_code = (int) wp_remote_retrieve_response_code( $response );
			$resp_json = json_decode( (string) wp_remote_retrieve_body( $response ), true );

			if ( in_array( $http_code, array( 200, 201 ), true ) && is_array( $resp_json ) && ! empty( $resp_json['success'] ) ) {
				$is_duplicate  = ! empty( $resp_json['duplicate'] );
				$lead_eligible = ( ! $cfg['testing'] ) && ( 201 === $http_code ) && ( ! $is_duplicate ) && ! empty( $resp_json['leadEligible'] );

				return new WP_REST_Response(
					array(
						'success'         => true,
						'durable'         => true,
						'duplicate'       => $is_duplicate,
						'externalOrderId' => $external_id,
						'leadEligible'    => $lead_eligible,
						'testingMode'     => $cfg['testing'],
						'order'           => $resp_json['order'] ?? null,
						'lookupToken'     => $resp_json['lookupToken'] ?? null,
					),
					$http_code
				);
			}

			$last_status = $http_code >= 400 ? $http_code : 503;
			$last_error  = ( is_array( $resp_json ) && ! empty( $resp_json['error'] ) )
				? sanitize_text_field( (string) $resp_json['error'] )
				: 'Order could not be confirmed by Boricart CRM.';

			// Do not retry non-transient client rejections.
			if ( ! in_array( $http_code, array( 502, 503, 504 ), true ) ) {
				break;
			}
		}

		return new WP_REST_Response(
			array(
				'success'         => false,
				'durable'         => false,
				'leadEligible'    => false,
				'externalOrderId' => $external_id,
				'error'           => $last_error,
			),
			$last_status
		);
	}

	/**
	 * Captures consented unfinished checkout contact + selected package before submission.
	 * Requires explicit consentGiven === true. Never sends notifications or pixels.
	 */
	public static function handle_abandoned_capture( WP_REST_Request $request ): WP_REST_Response {
		$ip = self::get_client_ip();
		if ( ! self::check_rate_limit( 'abd_ip:' . $ip, 20, 900 ) ) {
			return new WP_REST_Response( array( 'success' => false, 'error' => 'Rate limit exceeded.' ), 429 );
		}

		$body = $request->get_json_params();
		if ( ! is_array( $body ) || ! empty( $body['website_url'] ) ) {
			return new WP_REST_Response( array( 'success' => false, 'error' => 'Invalid request.' ), 400 );
		}

		if ( true !== ( $body['consentGiven'] ?? false ) ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => 'Explicit consent checkbox is required.' ),
				400
			);
		}

		$phone = self::normalize_phone( (string) ( $body['phone'] ?? '' ) );
		if ( '' === $phone ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => 'Valid phone or WhatsApp number required.' ),
				400
			);
		}

		$packages   = self::get_packages();
		$package_id = isset( $body['packageId'] ) ? sanitize_text_field( (string) $body['packageId'] ) : '';
		if ( ! isset( $packages[ $package_id ] ) ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => 'Please choose a QuickWipe pack offer first.' ),
				400
			);
		}
		$offer = $packages[ $package_id ];

		if ( ! self::check_rate_limit( 'abd_phone:' . hash( 'sha256', $phone ), 6, 1800 ) ) {
			return new WP_REST_Response( array( 'success' => true, 'deduplicated' => true ), 200 );
		}

		$endpoint = self::resolve_approved_endpoint( '/api/abandoned-leads' );
		if ( is_wp_error( $endpoint ) ) {
			return new WP_REST_Response(
				array( 'success' => false, 'code' => $endpoint->get_error_code(), 'error' => $endpoint->get_error_message() ),
				503
			);
		}

		$state   = sanitize_text_field( (string) ( $body['state'] ?? '' ) );
		$payload = array(
			'sourceDomain'   => self::SOURCE_DOMAIN,
			'formType'       => 'premium_sales',
			'customerName'   => sanitize_text_field( substr( (string) ( $body['customerName'] ?? '' ), 0, 120 ) ),
			'phone'          => $phone,
			'state'          => in_array( $state, self::get_nigerian_states(), true ) ? $state : '',
			'productId'      => self::PILOT_PRODUCT_ID,
			'productSlug'    => self::PILOT_PRODUCT_SLUG,
			'productName'    => self::PILOT_PRODUCT_NAME,
			'packageId'      => $offer['packageId'],
			'packageTitle'   => $offer['title'],
			'estimatedValue' => $offer['priceNgn'],
			'consentGiven'   => true,
			'consentVersion' => self::CONSENT_VERSION,
			'consentText'    => self::CONSENT_TEXT,
			'utmSource'      => sanitize_text_field( substr( (string) ( $body['utmSource'] ?? '' ), 0, 120 ) ),
			'utmMedium'      => sanitize_text_field( substr( (string) ( $body['utmMedium'] ?? '' ), 0, 120 ) ),
			'utmCampaign'    => sanitize_text_field( substr( (string) ( $body['utmCampaign'] ?? '' ), 0, 120 ) ),
		);

		$response = wp_remote_post(
			$endpoint,
			array(
				'timeout'     => self::REQUEST_TIMEOUT_SEC,
				'redirection' => 0,
				'headers'     => array( 'Content-Type' => 'application/json' ),
				'body'        => wp_json_encode( $payload ),
			)
		);

		if ( is_wp_error( $response ) ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => 'Could not save recovery preference right now.' ),
				503
			);
		}

		$code = (int) wp_remote_retrieve_response_code( $response );
		$json = json_decode( (string) wp_remote_retrieve_body( $response ), true );
		if ( ! in_array( $code, array( 200, 201 ), true ) || ! is_array( $json ) || empty( $json['success'] ) ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => 'Recovery preference was not saved.' ),
				$code >= 400 ? $code : 503
			);
		}

		return new WP_REST_Response(
			array(
				'success'      => true,
				'deduplicated' => ! empty( $json['deduplicated'] ),
				'leadId'       => $json['leadId'] ?? null,
				'optOutToken'  => $json['optOutToken'] ?? null,
				'expiresAt'    => $json['expiresAt'] ?? null,
			),
			$code
		);
	}

	/**
	 * Immediately opts out and redacts a previously captured abandoned-cart lead.
	 */
	public static function handle_abandoned_opt_out( WP_REST_Request $request ): WP_REST_Response {
		$ip = self::get_client_ip();
		if ( ! self::check_rate_limit( 'opt_ip:' . $ip, 30, 900 ) ) {
			return new WP_REST_Response( array( 'success' => false, 'error' => 'Rate limit exceeded.' ), 429 );
		}

		$body  = $request->get_json_params();
		$lead  = sanitize_text_field( (string) ( $body['leadId'] ?? '' ) );
		$token = sanitize_text_field( (string) ( $body['optOutToken'] ?? '' ) );

		if ( '' === $lead || strlen( $token ) < 20 ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => 'Valid leadId and optOutToken are required.' ),
				400
			);
		}

		$endpoint = self::resolve_approved_endpoint( '/api/abandoned-leads/opt-out' );
		if ( is_wp_error( $endpoint ) ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => $endpoint->get_error_message() ),
				503
			);
		}

		$response = wp_remote_post(
			$endpoint,
			array(
				'timeout'     => self::REQUEST_TIMEOUT_SEC,
				'redirection' => 0,
				'headers'     => array( 'Content-Type' => 'application/json' ),
				'body'        => wp_json_encode(
					array(
						'leadId'      => $lead,
						'optOutToken' => $token,
					)
				),
			)
		);

		if ( is_wp_error( $response ) ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => 'Could not reach opt-out service.' ),
				503
			);
		}

		$code = (int) wp_remote_retrieve_response_code( $response );
		$json = json_decode( (string) wp_remote_retrieve_body( $response ), true );
		if ( 200 !== $code || ! is_array( $json ) || empty( $json['optedOut'] ) ) {
			return new WP_REST_Response(
				array( 'success' => false, 'error' => 'Opt-out could not be completed.' ),
				$code >= 400 ? $code : 503
			);
		}

		return new WP_REST_Response( array( 'success' => true, 'optedOut' => true ), 200 );
	}

	/**
	 * Renders [boricart_quickwipe_form] shortcode with ZERO secrets in HTML or JS.
	 */
	public static function render_shortcode(): string {
		$cfg      = self::get_config();
		$packages = self::get_packages();
		$states   = self::get_nigerian_states();

		wp_enqueue_style( 'boricart-quickwipe-css' );
		wp_enqueue_script( 'boricart-quickwipe-js' );

		// Public-only client config — NEVER includes webhook secret, API base URL, or internal keys.
		wp_localize_script(
			'boricart-quickwipe-js',
			'BoricartQuickWipeConfig',
			array(
				'orderEndpoint'     => esc_url_raw( rest_url( self::REST_NAMESPACE . '/order' ) ),
				'abandonedEndpoint' => esc_url_raw( rest_url( self::REST_NAMESPACE . '/abandoned' ) ),
				'optOutEndpoint'    => esc_url_raw( rest_url( self::REST_NAMESPACE . '/opt-out' ) ),
				'wpNonce'           => wp_create_nonce( self::NONCE_ACTION ),
				'testingMode'       => (bool) $cfg['testing'],
				'mode'              => $cfg['mode'],
				'packages'          => array_values( $packages ),
				'renderedAt'        => time(),
			)
		);

		ob_start();
		?>
		<div class="bqw-wrapper" id="bqw-root">
			<?php if ( 'staging' === $cfg['mode'] || $cfg['testing'] ) : ?>
				<div class="bqw-staging-banner" role="status">
					<strong>Private Staging / Test Mode:</strong> Live API calls, tracking pixels, notifications, and fulfillment are disabled.
				</div>
			<?php endif; ?>

			<form id="bqw-order-form" class="bqw-form" novalidate>
				<h2 class="bqw-heading">Order QuickWipe Shoe Wipes</h2>
				<p class="bqw-subheading">Free nationwide delivery. Choose your pack offer below.</p>

				<fieldset class="bqw-fieldset">
					<legend class="bqw-label">1. Select Pack Offer</legend>
					<div class="bqw-packages">
						<?php $first = true; foreach ( $packages as $pkg ) : ?>
							<label class="bqw-package-card">
								<input
									type="radio"
									name="packageId"
									value="<?php echo esc_attr( $pkg['packageId'] ); ?>"
									<?php checked( $first ); ?>
								/>
								<span class="bqw-package-title"><?php echo esc_html( $pkg['title'] ); ?></span>
								<span class="bqw-package-price">&#8358;<?php echo esc_html( number_format_i18n( $pkg['priceNgn'] ) ); ?></span>
								<span class="bqw-package-delivery">Free delivery</span>
							</label>
						<?php $first = false; endforeach; ?>
					</div>
				</fieldset>

				<div class="bqw-field">
					<label for="bqw-name" class="bqw-label">Full Name *</label>
					<input id="bqw-name" name="customerName" type="text" required minlength="3" maxlength="150" autocomplete="name" />
				</div>

				<div class="bqw-grid-2">
					<div class="bqw-field">
						<label for="bqw-phone" class="bqw-label">Phone Number *</label>
						<input id="bqw-phone" name="phone" type="tel" required minlength="10" maxlength="20" autocomplete="tel" />
					</div>
					<div class="bqw-field">
						<label for="bqw-whatsapp" class="bqw-label">WhatsApp Number (optional)</label>
						<input id="bqw-whatsapp" name="whatsappNumber" type="tel" maxlength="20" />
					</div>
				</div>

				<div class="bqw-grid-2">
					<div class="bqw-field">
						<label for="bqw-state" class="bqw-label">State *</label>
						<select id="bqw-state" name="state" required>
							<option value="">Select state...</option>
							<?php foreach ( $states as $st ) : ?>
								<option value="<?php echo esc_attr( $st ); ?>"><?php echo esc_html( $st ); ?></option>
							<?php endforeach; ?>
						</select>
					</div>
					<div class="bqw-field">
						<label for="bqw-city" class="bqw-label">City / Town / LGA *</label>
						<input id="bqw-city" name="city" type="text" required minlength="2" maxlength="120" />
					</div>
				</div>

				<div id="bqw-payment-term-hint" class="bqw-hint" aria-live="polite">
					Full Pay on Delivery applies to <strong>Lagos, FCT - Abuja, and Port Harcourt only</strong>. Other locations require a commitment deposit (confirmed manually before dispatch; no amount charged here).
				</div>

				<div class="bqw-field">
					<label for="bqw-address" class="bqw-label">Full Delivery Street Address *</label>
					<textarea id="bqw-address" name="deliveryAddress" rows="2" required minlength="8" maxlength="500"></textarea>
				</div>

				<div class="bqw-consent-box">
					<label class="bqw-checkbox-label">
						<input id="bqw-consent" type="checkbox" name="abandonmentConsent" value="1" />
						<span><?php echo esc_html( self::CONSENT_TEXT ); ?></span>
					</label>
					<div id="bqw-consent-status" class="bqw-consent-status" hidden></div>
					<button type="button" id="bqw-opt-out-btn" class="bqw-link-btn" hidden>
						Opt out &amp; delete my saved recovery number
					</button>
				</div>

				<!-- Honeypot spam trap -->
				<div class="bqw-hp" aria-hidden="true">
					<label for="bqw-website">Leave blank</label>
					<input id="bqw-website" name="website_url" type="text" tabindex="-1" autocomplete="off" />
				</div>

				<div id="bqw-form-error" class="bqw-error" role="alert" hidden></div>

				<button type="submit" id="bqw-submit-btn" class="bqw-submit">
					Place Order
				</button>
			</form>

			<div id="bqw-thank-you" class="bqw-thank-you" hidden>
				<h2>Order Received</h2>
				<p id="bqw-ty-summary"></p>
				<p id="bqw-ty-term"></p>
				<p class="bqw-ty-note">Please keep your phone available for delivery confirmation.</p>
			</div>
		</div>
		<?php
		return (string) ob_get_clean();
	}
}

Boricart_QuickWipe_Bridge::boot();
