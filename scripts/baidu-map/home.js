function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function parseRecord(value) {
  if (typeof value !== 'string') return null
  try {
    const parsed = JSON.parse(value)
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

function queryValue(url, key) {
  const query = url.split('?')[1]?.split('#')[0]
  if (typeof query !== 'string') return null
  for (const part of query.split('&')) {
    const separator = part.indexOf('=')
    const rawKey = separator < 0 ? part : part.slice(0, separator)
    const rawValue = separator < 0 ? '' : part.slice(separator + 1)
    try {
      if (decodeURIComponent(rawKey.replace(/\+/g, ' ')) === key)
        return decodeURIComponent(rawValue.replace(/\+/g, ' '))
    } catch {
      return null
    }
  }
  return null
}

function isPersonalCenterAdsUrl(url) {
  if (!/^https:\/\/newclient\.map\.baidu\.com\/client\/phpui2\/\?/.test(url))
    return false
  if (queryValue(url, 'qt') !== 'ads') return false
  const types = queryValue(url, 'type')?.split(',') ?? []
  return (
    types.length === 3 &&
    types.includes('user_home_ctb_card_banner') &&
    types.includes('user_home_activity_banner_new') &&
    types.includes('user_home_icon')
  )
}

function validPersonalCenterPayload(payload) {
  const allowedTypes = new Set([
    'user_home_activity_banner_new',
    'user_home_icon',
  ])
  if (
    !isRecord(payload) ||
    !isRecord(payload.result) ||
    typeof payload.result.type !== 'number' ||
    payload.result.error !== 0 ||
    !isRecord(payload.ads) ||
    !isRecord(payload.ads.option) ||
    !Array.isArray(payload.ads.content)
  )
    return false

  return payload.ads.content.every(
    (item) =>
      isRecord(item) &&
      allowedTypes.has(item.type) &&
      parseRecord(item.data) !== null,
  )
}

function filterPersonalCenterBanner(payload) {
  if (!validPersonalCenterPayload(payload)) return payload
  const content = payload.ads.content
  const bannerCount = content.filter(
    (item) => item.type === 'user_home_activity_banner_new',
  ).length
  if (bannerCount !== 1) return payload
  return {
    ...payload,
    ads: {
      ...payload.ads,
      content: content.filter(
        (item) => item.type !== 'user_home_activity_banner_new',
      ),
    },
  }
}

function validRichContentPayload(payload) {
  return (
    isRecord(payload) &&
    payload.errno === 0 &&
    typeof payload.errmsg === 'string' &&
    isRecord(payload.data) &&
    isRecord(payload.data.posts) &&
    Array.isArray(payload.data.posts.content) &&
    payload.data.posts.content.every(
      (item) => isRecord(item) && typeof item.content_type === 'string',
    )
  )
}

function filterNearbyAdCard(payload) {
  if (!validRichContentPayload(payload)) return payload
  const content = payload.data.posts.content
  const hasConfirmedAd = content.some(
    (item) => item.content_type === 'feed_fengchao_ad_card',
  )
  if (!hasConfirmedAd) return payload
  return {
    ...payload,
    data: {
      ...payload.data,
      posts: {
        ...payload.data.posts,
        content: content.filter(
          (item) => item.content_type !== 'feed_fengchao_ad_card',
        ),
      },
    },
  }
}

function updateBaiduHome(body, url) {
  if (typeof body !== 'string' || !body.trim() || typeof url !== 'string')
    return {}

  let transform
  if (isPersonalCenterAdsUrl(url)) {
    transform = filterPersonalCenterBanner
  } else if (
    /^https:\/\/newclient\.map\.baidu\.com\/feed\/govui\/rich_content(?:\?|$)/.test(
      url,
    )
  ) {
    transform = filterNearbyAdCard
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

$done(updateBaiduHome($response.body, $request.url))
