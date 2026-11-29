/*
 * Independent homepage JSON filter based on the documented response fields in
 * BiliSR (MIT) and Biliverse ADBlock. See docs/bilibili-ad-filter.md.
 * No source code is copied; unknown and non-ad cards are retained.
 */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isKnownAdCard(item) {
  var type = item.card_type
  var target = item.card_goto
  return (
    (type === 'cm_v1' || type === 'cm_v2' || type === 'cm_double_v9') &&
    typeof target === 'string' &&
    /^ad(?:_|$)/.test(target)
  )
}

function stripAdBanners(item) {
  if (
    (item.card_type !== 'banner_v8' && item.card_type !== 'banner_ipad_v8') ||
    item.card_goto !== 'banner' ||
    !Array.isArray(item.banner_item)
  )
    return { item: item, changed: false }

  var banners = item.banner_item.filter(function (banner) {
    return !(
      isRecord(banner) &&
      (banner.type === 'ad' || banner.type === 'ad_inline')
    )
  })
  if (banners.length === item.banner_item.length)
    return { item: item, changed: false }
  if (banners.length === 0) return { item: null, changed: true }

  item.banner_item = banners
  return { item: item, changed: true }
}

function removeStaleHeaders(source) {
  var headers = {}
  Object.keys(source || {}).forEach(function (key) {
    if (!/^(content-length|content-encoding|etag|content-md5)$/i.test(key))
      headers[key] = source[key]
  })
  return headers
}

function filterHomepage(body, url, responseHeaders) {
  var target =
    typeof url === 'string' &&
    /^https:\/\/app\.bilibili\.com\/x\/v2\/feed\/index(?:\?[^#]*)?$/.test(url)
  if (!target || typeof body !== 'string' || body.length > 4194304) return {}

  try {
    var response = JSON.parse(body)
    if (
      !isRecord(response) ||
      response.code !== 0 ||
      !isRecord(response.data) ||
      !Array.isArray(response.data.items)
    )
      return {}

    var changed = false
    var items = []
    response.data.items.forEach(function (item) {
      if (!isRecord(item)) {
        items.push(item)
        return
      }
      if (isKnownAdCard(item)) {
        changed = true
        return
      }
      var result = stripAdBanners(item)
      if (result.changed) changed = true
      if (result.item !== null) items.push(result.item)
    })

    if (!changed) return {}
    response.data.items = items
    return {
      body: JSON.stringify(response),
      headers: removeStaleHeaders(responseHeaders),
    }
  } catch {
    return {}
  }
}

$done(filterHomepage($response.body, $request.url, $response.headers))
