// Cambiar la audiencia durante la revisión conserva los archivos ya preparados.
export function withReelAudience(body, graduation, shareToFeed) {
  const next = { ...body };
  if (graduation) {
    delete next.shareToFeed;
    delete next.automation;
    next.graduation = graduation;
  } else {
    delete next.graduation;
    next.shareToFeed = shareToFeed !== false;
  }
  return next;
}

export function matchesReelAudience(body, post) {
  if (body.graduation) {
    return post?.graduation === body.graduation && post.shareToFeed !== true && !post.automation;
  }
  return !post?.graduation && post?.shareToFeed === body.shareToFeed;
}
