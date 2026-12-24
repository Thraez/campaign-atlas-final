/** Classify a git push/commit failure from stderr into a plain-language reason.
 *  Never surfaces raw stderr text. */
export function classifyGitFailure(
  stderr: string,
): "offline" | "auth" | "behind" | "conflict" | "unknown" {
  const s = stderr.toLowerCase();
  // Before "offline": ssh ends a refused key with "Could not read from remote repository".
  if (
    s.includes("authentication failed") ||
    s.includes("could not read username") ||
    s.includes("permission denied")
  )
    return "auth";
  if (
    s.includes("could not resolve host") ||
    s.includes("could not read from remote") ||
    s.includes("unable to access")
  )
    return "offline";
  if (
    s.includes("non-fast-forward") ||
    s.includes("[rejected]") ||
    s.includes("fetch first") ||
    s.includes("behind")
  )
    return "behind";
  if (s.includes("conflict")) return "conflict";
  return "unknown";
}
