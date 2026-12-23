(function () {
  'use strict';

  var cfg = window.BoricartQuickWipeConfig;
  var form = document.getElementById('bqw-order-form');
  if (!cfg || !form) return;

  var stateEl = document.getElementById('bqw-state');
  var cityEl = document.getElementById('bqw-city');
  var nameEl = document.getElementById('bqw-name');
  var phoneEl = document.getElementById('bqw-phone');
  var consentEl = document.getElementById('bqw-consent');
  var consentStatusEl = document.getElementById('bqw-consent-status');
  var optOutBtn = document.getElementById('bqw-opt-out-btn');
  var hintEl = document.getElementById('bqw-payment-term-hint');
  var errorEl = document.getElementById('bqw-form-error');
  var submitBtn = document.getElementById('bqw-submit-btn');
  var thankYouEl = document.getElementById('bqw-thank-you');
  var tySummaryEl = document.getElementById('bqw-ty-summary');
  var tyTermEl = document.getElementById('bqw-ty-term');

  // Kept in page memory ONLY (never stored in localStorage/sessionStorage).
  var currentExternalOrderId = buildExternalOrderId();
  var submitting = false;
  var orderConfirmed = false;
  var debounceTimer = null;
  var lastCapturedKey = '';
  var savedLeadId = null;
  var savedOptOutToken = null;
  var leadEventSent = false;

  function buildExternalOrderId() {
    var bytes = new Uint8Array(6);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (var i = 0; i < bytes.length; i++) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    var hex = '';
    for (var j = 0; j < bytes.length; j++) {
      hex += bytes[j].toString(16).padStart(2, '0');
    }
    return 'WP-QW-' + Date.now() + '-' + hex;
  }

  function getSelectedPackageId() {
    var checked = form.querySelector('input[name="packageId"]:checked');
    return checked ? checked.value : '';
  }

  function isPortHarcourt(city) {
    var c = (city || '').trim().toLowerCase();
    if (!c) return false;
    return /^(port[\s-]*harcourt(\s+city)?|ph|phc)$/.test(c) || /\bport[\s-]*harcourt\b/.test(c);
  }

  function isFullPodEligible(state, city) {
    var s = (state || '').trim();
    if (s === 'Lagos' || s === 'FCT - Abuja') return true;
    if (s === 'Rivers' && isPortHarcourt(city)) return true;
    return false;
  }

  function updatePaymentTermHint() {
    var s = stateEl.value;
    var c = cityEl.value;
    if (!s) {
      hintEl.textContent =
        'Full Pay on Delivery applies to Lagos, FCT - Abuja, and Port Harcourt only. Other locations require a commitment deposit (confirmed manually; no amount charged here).';
      return;
    }
    if (isFullPodEligible(s, c)) {
      hintEl.textContent = 'Full Pay on Delivery available for ' + (s === 'Rivers' ? 'Port Harcourt' : s) + '. Free delivery.';
    } else {
      hintEl.textContent =
        'Commitment deposit required for this location before dispatch (amount confirmed by our team; nothing charged here). Free delivery.';
    }
  }

  function showError(msg) {
    errorEl.textContent = msg || 'Please check your details and try again.';
    errorEl.hidden = false;
  }

  function clearError() {
    errorEl.textContent = '';
    errorEl.hidden = true;
  }

  function getUtmParams() {
    var params = new URLSearchParams(window.location.search || '');
    return {
      utmSource: params.get('utm_source') || '',
      utmMedium: params.get('utm_medium') || '',
      utmCampaign: params.get('utm_campaign') || '',
      utmContent: params.get('utm_content') || '',
      fbclid: params.get('fbclid') || '',
      ttclid: params.get('ttclid') || '',
      gclid: params.get('gclid') || ''
    };
  }

  function normalizePhoneDigits(val) {
    return (val || '').replace(/\D/g, '');
  }

  function setConsentStatus(text, showOptOut) {
    consentStatusEl.textContent = text;
    consentStatusEl.hidden = !text;
    optOutBtn.hidden = !showOptOut;
  }

  function scheduleAbandonedCapture() {
    if (orderConfirmed || !consentEl.checked) return;
    if (debounceTimer) window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(runAbandonedCapture, 1200);
  }

  function runAbandonedCapture() {
    if (orderConfirmed || !consentEl.checked) return;
    var digits = normalizePhoneDigits(phoneEl.value);
    var packageId = getSelectedPackageId();
    if (digits.length < 10 || digits.length > 15 || !packageId) return;

    var key = digits + '|' + packageId + '|' + (stateEl.value || '');
    if (key === lastCapturedKey) return;
    lastCapturedKey = key;

    var utm = getUtmParams();
    fetch(cfg.abandonedEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-WP-Nonce': cfg.wpNonce
      },
      body: JSON.stringify({
        consentGiven: true,
        customerName: (nameEl.value || '').trim(),
        phone: (phoneEl.value || '').trim(),
        state: stateEl.value || '',
        packageId: packageId,
        utmSource: utm.utmSource,
        utmMedium: utm.utmMedium,
        utmCampaign: utm.utmCampaign,
        website_url: (form.website_url && form.website_url.value) || ''
      })
    })
      .then(function (res) {
        return res.json().then(function (json) {
          return { ok: res.ok, json: json };
        });
      })
      .then(function (result) {
        if (result.ok && result.json && result.json.success) {
          savedLeadId = result.json.leadId || savedLeadId;
          savedOptOutToken = result.json.optOutToken || savedOptOutToken;
          setConsentStatus('Recovery contact saved with your permission. You can opt out anytime.', !!(savedLeadId && savedOptOutToken));
        } else {
          lastCapturedKey = '';
        }
      })
      .catch(function () {
        lastCapturedKey = '';
      });
  }

  optOutBtn.addEventListener('click', function () {
    if (!savedLeadId || !savedOptOutToken) return;
    optOutBtn.disabled = true;
    fetch(cfg.optOutEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-WP-Nonce': cfg.wpNonce
      },
      body: JSON.stringify({
        leadId: savedLeadId,
        optOutToken: savedOptOutToken
      })
    })
      .then(function (res) {
        return res.json();
      })
      .then(function (json) {
        if (json && json.optedOut) {
          savedLeadId = null;
          savedOptOutToken = null;
          lastCapturedKey = '';
          consentEl.checked = false;
          setConsentStatus('Opted out. Your recovery number has been removed.', false);
        } else {
          setConsentStatus('Could not opt out right now. Please try again.', true);
        }
      })
      .catch(function () {
        setConsentStatus('Network issue while opting out. Please try again.', true);
      })
      .finally(function () {
        optOutBtn.disabled = false;
      });
  });

  stateEl.addEventListener('change', function () {
    updatePaymentTermHint();
    scheduleAbandonedCapture();
  });
  cityEl.addEventListener('input', updatePaymentTermHint);
  phoneEl.addEventListener('input', scheduleAbandonedCapture);
  nameEl.addEventListener('input', scheduleAbandonedCapture);
  consentEl.addEventListener('change', function () {
    if (consentEl.checked) {
      scheduleAbandonedCapture();
    } else if (savedLeadId && savedOptOutToken) {
      optOutBtn.click();
    } else {
      setConsentStatus('', false);
    }
  });
  form.querySelectorAll('input[name="packageId"]').forEach(function (radio) {
    radio.addEventListener('change', scheduleAbandonedCapture);
  });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    if (submitting || orderConfirmed) return;
    clearError();

    var packageId = getSelectedPackageId();
    var customerName = (nameEl.value || '').trim();
    var phone = (phoneEl.value || '').trim();
    var whatsappNumber = (form.whatsappNumber.value || '').trim();
    var state = (stateEl.value || '').trim();
    var city = (cityEl.value || '').trim();
    var deliveryAddress = (form.deliveryAddress.value || '').trim();
    var hp = (form.website_url && form.website_url.value) || '';

    if (hp) {
      showError('Submission rejected.');
      return;
    }
    if (!packageId || customerName.length < 3 || normalizePhoneDigits(phone).length < 10) {
      showError('Please choose a pack offer and enter your full name and valid phone number.');
      return;
    }
    if (!state || city.length < 2 || deliveryAddress.length < 8) {
      showError('Please enter your state, city/LGA, and full street delivery address.');
      return;
    }

    submitting = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Submitting order…';

    var utm = getUtmParams();
    fetch(cfg.orderEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-WP-Nonce': cfg.wpNonce
      },
      body: JSON.stringify({
        externalOrderId: currentExternalOrderId,
        packageId: packageId,
        quantity: 1,
        customerName: customerName,
        phone: phone,
        whatsappNumber: whatsappNumber,
        state: state,
        city: city,
        deliveryAddress: deliveryAddress,
        utmSource: utm.utmSource,
        utmMedium: utm.utmMedium,
        utmCampaign: utm.utmCampaign,
        utmContent: utm.utmContent,
        fbclid: utm.fbclid,
        ttclid: utm.ttclid,
        gclid: utm.gclid,
        formRenderedAt: cfg.renderedAt,
        website_url: hp
      })
    })
      .then(function (res) {
        return res.json().then(function (json) {
          return { ok: res.ok, status: res.status, json: json };
        });
      })
      .then(function (result) {
        var json = result.json || {};
        // Thank-you screen shown ONLY on confirmed durable 201 or 200 duplicate success.
        if (result.ok && json.success === true && json.durable === true && json.order && (result.status === 201 || (result.status === 200 && json.duplicate === true))) {
          orderConfirmed = true;
          savedLeadId = null;
          savedOptOutToken = null;
          if (debounceTimer) window.clearTimeout(debounceTimer);

          form.hidden = true;
          tySummaryEl.textContent =
            'Order ' + String(json.order.orderNumber || currentExternalOrderId) +
            ' — Total: ₦' + Number(json.order.totalAmount || 0).toLocaleString('en-NG') +
            ' (Free delivery).';

          if (json.order.paymentTerm === 'deposit_required') {
            tyTermEl.textContent =
              'Payment term: Commitment deposit required before dispatch. Our team will confirm the amount with you manually; nothing has been charged.';
          } else {
            tyTermEl.textContent = 'Payment term: Full Pay on Delivery.';
          }

          thankYouEl.hidden = false;

          // Never fire live pixels in staging/testing mode, and never double-fire.
          if (!cfg.testingMode && !leadEventSent && json.leadEligible === true && !json.duplicate) {
            leadEventSent = true;
            // Live tracking integration intentionally left disabled in pilot plugin.
          }
          return;
        }

        // Preserve currentExternalOrderId so retrying safely deduplicates on the server.
        showError(json.error || 'Could not confirm your order yet. Please tap Place Order to retry safely.');
      })
      .catch(function () {
        showError('Connection error. Please tap Place Order to retry safely with the same order reference.');
      })
      .finally(function () {
        submitting = false;
        submitBtn.disabled = false;
        submitBtn.textContent = 'Place Order';
      });
  });

  updatePaymentTermHint();
})();
