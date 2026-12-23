<?php
/**
 * Safe STAGING-ONLY wp-config.php sample constants for Boricart QuickWipe CRM Bridge.
 * Copy to wp-config.php ONLY on a private staging WordPress site.
 * DO NOT commit real secrets or point staging mode at live boricart.com.ng / shopatboricart.com.ng.
 */

define( 'BORICART_QUICKWIPE_MODE', 'staging' );
define( 'BORICART_QUICKWIPE_ALLOW_LIVE', false );
define( 'BORICART_QUICKWIPE_TESTING', true );

// Localhost-only / private staging Express API base URL:
define( 'BORICART_QUICKWIPE_API_BASE_URL', 'http://127.0.0.1:3000' );

// Explicitly approved staging hosts (production domains are ALWAYS blocked in staging mode):
define( 'BORICART_QUICKWIPE_ALLOWED_HOSTS', array( '127.0.0.1', 'localhost' ) );

// Server-side shared HMAC secret (must match SHOPATBORICART_WEBHOOK_SECRET on Boricart server).
// Replace placeholder via secret manager / server env var in staging — NEVER paste real secrets in git.
define( 'BORICART_QUICKWIPE_WEBHOOK_SECRET', '<SET_STAGING_SHARED_SECRET_SERVER_SIDE_ONLY>' );
