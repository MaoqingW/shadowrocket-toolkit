const targetUrl =
  /^https:\/\/asset\.doubanio\.com\/cuphead\/rexxar-core\/subject\/(subject|recommendation)-[a-f0-9]+\.html(?:\?|$)/
const adBranch =
  /case(["'])ad\1\s*:\s*return\s+[A-Za-z_$][\w$]*\.createElement\([A-Za-z_$][\w$]*,[A-Za-z_$][\w$]*\);(?=default:)/g
const requiredMarkers = [
  'show_ad_mark',
  'click_track_urls',
  'unknown suggestItem',
  'is_douban_ad_link:1',
]

function logResult(family, markers, matches, result) {
  const logger = globalThis.console
  if (logger && typeof logger.log === 'function')
    logger.log(
      `[Douban Rexxar] family=${family} markers=${markers}/${requiredMarkers.length} matches=${matches} result=${result}`,
    )
}

function updateRexxar(body, url) {
  const match = typeof url === 'string' ? url.match(targetUrl) : null
  if (!match || typeof body !== 'string' || !body) return {}

  const family = match[1]
  const markerCount = requiredMarkers.filter((marker) =>
    body.includes(marker),
  ).length
  const matches = body.match(adBranch) ?? []
  if (markerCount !== requiredMarkers.length || matches.length !== 1) {
    logResult(family, markerCount, matches.length, 'pass-through')
    return {}
  }

  try {
    const output = body.replace(
      adBranch,
      (_branch, quote) => `case${quote}ad${quote}:return null;`,
    )
    if (output === body) {
      logResult(family, markerCount, matches.length, 'pass-through')
      return {}
    }
    logResult(family, markerCount, matches.length, 'patched')
    return { body: output }
  } catch {
    logResult(family, markerCount, matches.length, 'pass-through')
    return {}
  }
}

$done(updateRexxar($response.body, $request.url))
