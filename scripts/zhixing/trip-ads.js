function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function updateZhixingTripAds(body, url, method) {
  if (
    typeof body !== 'string' ||
    !body.trim() ||
    typeof url !== 'string' ||
    !/^https:\/\/m\.ctrip\.com\/restapi\/soa2\/13916\/json\/tripAds(?:\?|$)/.test(
      url,
    ) ||
    method !== 'POST'
  )
    return {}

  try {
    const payload = JSON.parse(body)
    if (
      !isRecord(payload) ||
      !isRecord(payload.ResponseStatus) ||
      payload.ResponseStatus.Ack !== 'Success' ||
      payload.code !== 200 ||
      payload.message !== 'SUCCESS' ||
      !Array.isArray(payload.seats)
    )
      return {}

    if (payload.seats.length === 0) return {}

    payload.seats = []
    return { body: JSON.stringify(payload) }
  } catch {
    return {}
  }
}

$done(updateZhixingTripAds($response.body, $request.url, $request.method))
