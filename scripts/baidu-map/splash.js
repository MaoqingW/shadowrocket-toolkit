function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isJsonRecord(value) {
  if (typeof value !== 'string') return false
  try {
    return isRecord(JSON.parse(value))
  } catch {
    return false
  }
}

function validAfdAdInfo(value) {
  return (
    isRecord(value) &&
    Array.isArray(value.material) &&
    value.material.length > 0 &&
    value.material.every((material) => {
      if (!isRecord(material) || typeof material.info !== 'string') return false
      try {
        const info = JSON.parse(material.info)
        return (
          Array.isArray(info) &&
          info.length > 0 &&
          info.every(
            (item) => isRecord(item) && typeof item.adType === 'string',
          )
        )
      } catch {
        return false
      }
    })
  )
}

function validAfdPayload(payload) {
  if (
    !isRecord(payload) ||
    payload.errno !== 0 ||
    typeof payload.errmsg !== 'string' ||
    !isRecord(payload.res) ||
    !Array.isArray(payload.res.ad) ||
    !isRecord(payload.res.splash) ||
    !isJsonRecord(payload.res.splash.src_ext_info)
  )
    return false

  return payload.res.ad.every(
    (ad) =>
      isRecord(ad) &&
      typeof ad.locCode === 'string' &&
      Array.isArray(ad.adInfo) &&
      ad.adInfo.length > 0 &&
      ad.adInfo.every(validAfdAdInfo),
  )
}

function validNumericFields(value, fields) {
  return (
    isRecord(value) &&
    fields.every(
      (field) =>
        typeof value[field] === 'number' && Number.isFinite(value[field]),
    )
  )
}

function validEcomPolicy(policy) {
  return (
    isRecord(policy) &&
    validNumericFields(policy.show_limit, [
      'expose_interval',
      'expose_times',
    ]) &&
    validNumericFields(policy.screen, ['maximum_startup_time']) &&
    validNumericFields(policy.shake_limit, ['is_shake']) &&
    validNumericFields(policy.wakeup_limit, [
      'voice_switch',
      'carplay_switch',
    ]) &&
    validNumericFields(policy.cold_start_config, [
      'limit_show_times',
      'limit_show_interval',
      'limit_show_progamming_switch',
    ]) &&
    validNumericFields(policy.hot_start_config, [
      'limit_show_times',
      'cold_interval',
      'hot_interval',
    ]) &&
    validNumericFields(policy.speed_limit, ['speed_switch'])
  )
}

function validEcomAd(ad) {
  return (
    isRecord(ad) &&
    typeof ad.material_id === 'string' &&
    typeof ad.template_id === 'number' &&
    Number.isFinite(ad.template_id) &&
    typeof ad.priority === 'number' &&
    Number.isFinite(ad.priority) &&
    typeof ad.channel === 'string' &&
    typeof ad.data_src === 'number' &&
    Number.isFinite(ad.data_src) &&
    isRecord(ad.shake_limit)
  )
}

function validEcomPayload(payload) {
  return (
    isRecord(payload) &&
    payload.code === 0 &&
    typeof payload.message === 'string' &&
    isRecord(payload.result) &&
    typeof payload.result.req_id === 'string' &&
    validEcomPolicy(payload.result.policy) &&
    Array.isArray(payload.result.ad_info) &&
    payload.result.ad_info.every(validEcomAd)
  )
}

function validPlatformPayload(payload) {
  const config = payload?.data?.global
  return (
    isRecord(payload) &&
    payload.error_code === 0 &&
    typeof payload.error_message === 'string' &&
    isRecord(payload.data) &&
    isRecord(config) &&
    (config.nad_splash_query_enable === '0' ||
      config.nad_splash_query_enable === '1') &&
    typeof config.nad_splash_query_timeout === 'string'
  )
}

function filterAfdEntry(payload) {
  if (!validAfdPayload(payload) || payload.res.ad.length === 0) return payload
  return { ...payload, res: { ...payload.res, ad: [] } }
}

function filterEcomEntry(payload) {
  if (!validEcomPayload(payload) || payload.result.ad_info.length === 0)
    return payload
  return {
    ...payload,
    result: { ...payload.result, ad_info: [] },
  }
}

function disableNativeSplashQuery(payload) {
  if (
    !validPlatformPayload(payload) ||
    payload.data.global.nad_splash_query_enable === '0'
  )
    return payload
  return {
    ...payload,
    data: {
      ...payload.data,
      global: { ...payload.data.global, nad_splash_query_enable: '0' },
    },
  }
}

function updateBaiduSplash(body, url) {
  if (typeof body !== 'string' || !body.trim() || typeof url !== 'string')
    return {}

  let transform
  if (
    /^https:\/\/afd\.baidu\.com\/afd\/entry(?:\?|$)/.test(url) &&
    /[?&]action=(?:query|update)(?:&|#|$)/.test(url)
  ) {
    transform = filterAfdEntry
  } else if (
    /^https:\/\/ecom\.map\.baidu\.com\/ad-ops\/afd\/entry(?:\?|$)/.test(url)
  ) {
    transform = filterEcomEntry
  } else if (
    /^https:\/\/afdconf\.baidu\.com\/afd\/platform(?:\?|$)/.test(url)
  ) {
    transform = disableNativeSplashQuery
  } else {
    return {}
  }

  try {
    const input = JSON.parse(body)
    const output = transform(input)
    return output === input ? {} : { body: JSON.stringify(output) }
  } catch {
    return {}
  }
}

$done(updateBaiduSplash($response.body, $request.url))
