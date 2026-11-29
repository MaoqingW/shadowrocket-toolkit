function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function updateYangjibaoAdConfig(body, url, method) {
  if (
    typeof body !== 'string' ||
    !body.trim() ||
    typeof url !== 'string' ||
    !/^https:\/\/app-api\.yangjibao\.com\/content\/v1\/ad\/config(?:\?|$)/.test(
      url,
    ) ||
    method !== 'GET'
  )
    return {}

  try {
    const payload = JSON.parse(body)
    const splash = payload?.data?.splash
    const discover = payload?.data?.feed?.discover

    if (
      !isRecord(payload) ||
      payload.code !== 200 ||
      !isRecord(payload.data) ||
      !isRecord(splash) ||
      typeof splash.switch !== 'boolean' ||
      !isRecord(payload.data.feed) ||
      !isRecord(discover) ||
      typeof discover.switch !== 'boolean'
    )
      return {}

    if (!splash.switch && !discover.switch) return {}

    splash.switch = false
    discover.switch = false
    return { body: JSON.stringify(payload) }
  } catch {
    return {}
  }
}

$done(updateYangjibaoAdConfig($response.body, $request.url, $request.method))
