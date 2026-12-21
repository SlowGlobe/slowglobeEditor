/**
 * SpotifyEmbed wants only the path after open.spotify.com, e.g. `track/54h1RKrrFJDsNOfhwmqu9o`.
 * Accepts a full share link too and cuts it down. Returns undefined if it isn't a Spotify link.
 */
export function normalizeSpotifyUrl(input: string): string | undefined {
  const text = input.trim()
  const m =
    /(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?)?(track|album|playlist|episode|show|artist)\/([A-Za-z0-9]+)/.exec(
      text
    )
  return m ? `${m[1]}/${m[2]}` : undefined
}
