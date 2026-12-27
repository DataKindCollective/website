// Looks up a nonprofit's EIN in the IRS master file, through ProPublica's free Nonprofit Explorer API.
// This only gives the reviewer a head start: a person always makes the decision.
export interface Lookup { status: 'match' | 'name_differs' | 'not_501c3' | 'not_found' | 'unavailable'; detail: string }

const words = (s: string) => new Set(s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/)
  .filter((w) => w && !['the', 'inc', 'incorporated', 'corp', 'corporation', 'of', 'and', 'a'].includes(w)));

export const formatEin = (raw: string) => {
  const digits = raw.replace(/\D/g, '');
  return digits.length === 9 && /^[\d\s-]+$/.test(raw) ? `${digits.slice(0, 2)}-${digits.slice(2)}` : '';
};

export async function lookUpEin(ein: string, legalName: string): Promise<Lookup> {
  try {
    const res = await fetch(`https://projects.propublica.org/nonprofits/api/v2/organizations/${Number(ein.replace('-', ''))}.json`, {
      signal: AbortSignal.timeout(5000), headers: { accept: 'application/json' },
    });
    if (res.status === 404) return { status: 'not_found', detail: 'No IRS record found for this EIN.' };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const org = ((await res.json()) as { organization?: Record<string, unknown> }).organization;
    if (!org?.name || org.name === 'Unknown Organization') return { status: 'not_found', detail: 'No IRS record found for this EIN.' };
    const place = [org.city, org.state].filter(Boolean).join(', ');
    const detail = `IRS record: ${org.name}${place ? `, ${place}` : ''}.`.slice(0, 300);
    if (org.subsection_code !== 3) return { status: 'not_501c3', detail: `${detail} Not listed as a 501(c)(3).` };
    const a = words(legalName), b = words(String(org.name));
    const shared = [...a].filter((w) => b.has(w)).length;
    return shared && shared >= Math.min(a.size, b.size) / 2 ? { status: 'match', detail } : { status: 'name_differs', detail };
  } catch (e) {
    console.warn('registry lookup failed', (e as Error).name);
    return { status: 'unavailable', detail: 'The lookup was not available. Check this EIN by hand.' };
  }
}
