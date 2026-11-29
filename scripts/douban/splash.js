function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key)
}

function validIdentifier(value) {
  return (
    value === null ||
    (typeof value === 'string' && value.length > 0) ||
    (typeof value === 'number' && Number.isFinite(value))
  )
}

function validInfo(value) {
  return value === null || isRecord(value)
}

function validSplashShow(payload) {
  const fields = [
    'ad_info',
    'sdk_info',
    'ad_bid_info',
    'preload_ad_id',
    'preload_ad_info',
    'backup_ad_id',
    'backup_ad_info',
  ]
  if (!isRecord(payload) || !fields.every((key) => hasOwn(payload, key)))
    return false

  if (
    !validInfo(payload.ad_info) ||
    typeof payload.sdk_info !== 'string' ||
    typeof payload.ad_bid_info !== 'string' ||
    !validIdentifier(payload.preload_ad_id) ||
    !validInfo(payload.preload_ad_info) ||
    !validIdentifier(payload.backup_ad_id) ||
    !validInfo(payload.backup_ad_info)
  )
    return false

  try {
    return (
      Array.isArray(JSON.parse(payload.sdk_info)) &&
      isRecord(JSON.parse(payload.ad_bid_info))
    )
  } catch {
    return false
  }
}

function removeSplashShowAds(payload) {
  if (!validSplashShow(payload)) return payload
  return {
    ...payload,
    ad_info: null,
    sdk_info: '[]',
    ad_bid_info: '{}',
    preload_ad_id: null,
    preload_ad_info: null,
    backup_ad_id: null,
    backup_ad_info: null,
  }
}

function validPreloadAds(payload) {
  return (
    isRecord(payload) &&
    Array.isArray(payload.ads) &&
    payload.ads.every(
      (ad) =>
        isRecord(ad) &&
        (typeof ad.ad_id === 'string' ||
          (typeof ad.ad_id === 'number' && Number.isFinite(ad.ad_id))),
    )
  )
}

function removeSplashPreloadAds(payload) {
  if (!validPreloadAds(payload) || payload.ads.length === 0) return payload
  return { ...payload, ads: [] }
}

function updateDoubanSplash(body, url) {
  if (typeof body !== 'string' || !body.trim() || typeof url !== 'string')
    return {}

  let transform
  if (/\/v2\/app_ads\/splash_show(?:\?|$)/.test(url)) {
    transform = removeSplashShowAds
  } else if (/\/v2\/app_ads\/splash_preload(?:\?|$)/.test(url)) {
    transform = removeSplashPreloadAds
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

$done(updateDoubanSplash($response.body, $request.url))
