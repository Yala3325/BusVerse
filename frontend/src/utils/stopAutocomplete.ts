import type { StopSummary } from '@/types/transit';

export interface EnrichedStopOption extends StopSummary {
  teluguName?: string;
  district?: string;
  stopType?: string;
  isRecent?: boolean;
}

interface TownAliasEntry {
  canonicalAscii: string;
  aliases: string[];
  teluguName: string;
  district?: string;
}

const STOPS_INDEX_URL = '/data/apsrtc-stops.v1.json';
const STOPS_STORAGE_KEY = 'sanchari_stops_idx_v1';
const MAJOR_HUB_BIAS = new Set([
  'kadapa',
  'kalyandurgam',
  'kambadur',
  'kadiri',
  'kakinada',
  'kanigiri',
  'tirupati',
  'tirupathi',
  'vijayawada',
  'visakhapatnam',
  'anantapur',
  'guntur',
  'kurnool',
  'nellore',
  'rajahmundry',
  'rajampet',
  'ongole',
  'chittoor',
  'eluru',
  'srikakulam',
  'vizianagaram',
  'proddatur',
  'nandyal',
  'hindupur',
  'bengaluru',
  'hyderabad',
  'chennai',
]);

const TOWN_ALIASES: TownAliasEntry[] = [
  { canonicalAscii: 'kadapa', aliases: ['kadapa', 'cuddapah', 'కడప'], teluguName: 'కడప', district: 'YSR Kadapa' },
  { canonicalAscii: 'kambadur', aliases: ['kambadur', 'kamabadur', 'kambaduru', 'కంబదూరు'], teluguName: 'కంబదూరు', district: 'Anantapur' },
  { canonicalAscii: 'kalyandurgam', aliases: ['kalyandurgam', 'kalyandurg', 'kalyanadurgam', 'kalyanadurg', 'కళ్యాణదుర్గం', 'కల్యాణదుర్గం'], teluguName: 'కళ్యాణదుర్గం', district: 'Anantapur' },
  { canonicalAscii: 'kadiri', aliases: ['kadiri', 'కదిరి'], teluguName: 'కదిరి', district: 'Sri Sathya Sai' },
  { canonicalAscii: 'kakinada', aliases: ['kakinada', 'కాకినాడ'], teluguName: 'కాకినాడ', district: 'Kakinada' },
  { canonicalAscii: 'kanigiri', aliases: ['kanigiri', 'కనిగిరి'], teluguName: 'కనిగిరి', district: 'Prakasam' },
  { canonicalAscii: 'tirupati', aliases: ['tirupati', 'tirupathi', 'తిరుపతి'], teluguName: 'తిరుపతి', district: 'Tirupati' },
  { canonicalAscii: 'tirumala', aliases: ['tirumala', 'తిరుమల'], teluguName: 'తిరుమల', district: 'Tirupati' },
  { canonicalAscii: 'vijayawada', aliases: ['vijayawada', 'bezwada', 'pnbs', 'autonagar', 'విజయవాడ'], teluguName: 'విజయవాడ', district: 'NTR' },
  { canonicalAscii: 'visakhapatnam', aliases: ['visakhapatnam', 'vizag', 'waltair', 'విశాఖపట్నం', 'వైజాగ్'], teluguName: 'విశాఖపట్నం', district: 'Visakhapatnam' },
  { canonicalAscii: 'anantapur', aliases: ['anantapur', 'ananthapur', 'ananthapuram', 'anantapuramu', 'అనంతపురం'], teluguName: 'అనంతపురం', district: 'Anantapur' },
  { canonicalAscii: 'rajampet', aliases: ['rajampet', 'rajampeta', 'రాజంపేట'], teluguName: 'రాజంపేట', district: 'Annamayya' },
  { canonicalAscii: 'bengaluru', aliases: ['bengaluru', 'bangalore', 'kempegowda', 'బెంగళూరు'], teluguName: 'బెంగళూరు', district: 'Karnataka' },
  { canonicalAscii: 'hyderabad', aliases: ['hyderabad', 'mgbs', 'jbs', 'హైదరాబాద్'], teluguName: 'హైదరాబాద్', district: 'Telangana' },
  { canonicalAscii: 'chennai', aliases: ['chennai', 'madras', 'koyambedu', 'చెన్నై'], teluguName: 'చెన్నై', district: 'Tamil Nadu' },
  { canonicalAscii: 'guntur', aliases: ['guntur', 'గుంటూరు'], teluguName: 'గుంటూరు', district: 'Guntur' },
  { canonicalAscii: 'kurnool', aliases: ['kurnool', 'కర్నూలు'], teluguName: 'కర్నూలు', district: 'Kurnool' },
  { canonicalAscii: 'nellore', aliases: ['nellore', 'నెల్లూరు'], teluguName: 'నెల్లూరు', district: 'SPSR Nellore' },
  { canonicalAscii: 'rajahmundry', aliases: ['rajahmundry', 'rajamahendravaram', 'రాజమండ్రి', 'రాజమహేంద్రవరం'], teluguName: 'రాజమండ్రి', district: 'East Godavari' },
  { canonicalAscii: 'ongole', aliases: ['ongole', 'ఒంగోలు'], teluguName: 'ఒంగోలు', district: 'Prakasam' },
  { canonicalAscii: 'chittoor', aliases: ['chittoor', 'చిత్తూరు'], teluguName: 'చిత్తూరు', district: 'Chittoor' },
  { canonicalAscii: 'proddatur', aliases: ['proddatur', 'proddutur', 'ప్రొద్దుటూరు'], teluguName: 'ప్రొద్దుటూరు', district: 'YSR Kadapa' },
  { canonicalAscii: 'nandyal', aliases: ['nandyal', 'nandyala', 'నంద్యాల'], teluguName: 'నంద్యాల', district: 'Nandyal' },
  { canonicalAscii: 'hindupur', aliases: ['hindupur', 'hindupuram', 'హిందూపురం'], teluguName: 'హిందూపురం', district: 'Sri Sathya Sai' },
  { canonicalAscii: 'rayachoti', aliases: ['rayachoti', 'rayachoty', 'రాయచోటి'], teluguName: 'రాయచోటి', district: 'Annamayya' },
  { canonicalAscii: 'madanapalle', aliases: ['madanapalle', 'madanapalli', 'మదనపల్లె'], teluguName: 'మదనపల్లె', district: 'Annamayya' },
  { canonicalAscii: 'dharmavaram', aliases: ['dharmavaram', 'ధర్మవరం'], teluguName: 'ధర్మవరం', district: 'Sri Sathya Sai' },
  { canonicalAscii: 'puttaparthi', aliases: ['puttaparthi', 'puttaparti', 'పుట్టపర్తి'], teluguName: 'పుట్టపర్తి', district: 'Sri Sathya Sai' },
  { canonicalAscii: 'rayadurg', aliases: ['rayadurg', 'rayadurgam', 'రాయదుర్గం'], teluguName: 'రాయదుర్గం', district: 'Anantapur' },
  { canonicalAscii: 'uravakonda', aliases: ['uravakonda', 'ఉరవకొండ'], teluguName: 'ఉరవకొండ', district: 'Anantapur' },
  { canonicalAscii: 'guntakal', aliases: ['guntakal', 'gunthakal', 'గుంతకల్లు'], teluguName: 'గుంతకల్లు', district: 'Anantapur' },
  { canonicalAscii: 'tadipatri', aliases: ['tadipatri', 'tadpatri', 'తాడిపత్రి'], teluguName: 'తాడిపత్రి', district: 'Anantapur' },
  { canonicalAscii: 'srikakulam', aliases: ['srikakulam', 'శ్రీకాకుళం'], teluguName: 'శ్రీకాకుళం', district: 'Srikakulam' },
  { canonicalAscii: 'vizianagaram', aliases: ['vizianagaram', 'విజయనగరం'], teluguName: 'విజయనగరం', district: 'Vizianagaram' },
  { canonicalAscii: 'eluru', aliases: ['eluru', 'ఏలూరు'], teluguName: 'ఏలూరు', district: 'Eluru' },
  { canonicalAscii: 'tenali', aliases: ['tenali', 'తెనాలి'], teluguName: 'తెనాలి', district: 'Guntur' },
  { canonicalAscii: 'bhimavaram', aliases: ['bhimavaram', 'భీమవరం'], teluguName: 'భీమవరం', district: 'West Godavari' },
  { canonicalAscii: 'amaravati', aliases: ['amaravati', 'amaravathi', 'అమరావతి'], teluguName: 'అమరావతి', district: 'Palnadu' },
];

type CompactStopTuple = [string, string, number, number];

let memoryStopsIndex: EnrichedStopOption[] | null = null;
let loadPromise: Promise<EnrichedStopOption[]> | null = null;

function inferStopMetadata(stopName: string): {
  teluguName?: string;
  district?: string;
  stopType: string;
} {
  const lower = stopName.toLowerCase();
  const stopType =
    /\b(bus station|bs|bus stand|depot|complex|pnbs|mgbs|jbs)\b/i.test(stopName)
      ? 'Bus Station'
      : /\b(junction|jn|x road|cross|circle|bypass)\b/i.test(stopName)
        ? 'Junction'
        : 'Bus Stop';

  for (const entry of TOWN_ALIASES) {
    if (lower === entry.canonicalAscii || lower.startsWith(`${entry.canonicalAscii} `) || lower.includes(entry.canonicalAscii)) {
      return { teluguName: entry.teluguName, district: entry.district, stopType };
    }
  }
  return { stopType };
}

function hydrateCompactStops(raw: CompactStopTuple[]): EnrichedStopOption[] {
  return raw.map(([stopId, stopName, latitude, longitude]) => {
    const meta = inferStopMetadata(stopName);
    return {
      stopId,
      stopName,
      latitude,
      longitude,
      distanceKm: null,
      ...meta,
    };
  });
}

export function setStopsIndexForTesting(stops: EnrichedStopOption[] | null): void {
  memoryStopsIndex = stops;
  loadPromise = null;
}

export async function ensureStopsIndexLoaded(): Promise<EnrichedStopOption[]> {
  if (memoryStopsIndex) return memoryStopsIndex;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const cached = window.localStorage.getItem(STOPS_STORAGE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached) as { version?: number; stops?: CompactStopTuple[] };
          if (parsed?.version === 1 && Array.isArray(parsed.stops) && parsed.stops.length > 0) {
            memoryStopsIndex = hydrateCompactStops(parsed.stops);
            return memoryStopsIndex;
          }
        }
      }
    } catch {
      // Ignore storage read issues.
    }

    try {
      const resp = await fetch(STOPS_INDEX_URL, { headers: { Accept: 'application/json' } });
      if (!resp.ok) return [];
      const payload = (await resp.json()) as { version?: number; stops?: CompactStopTuple[] };
      if (!Array.isArray(payload?.stops)) return [];
      memoryStopsIndex = hydrateCompactStops(payload.stops);
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(STOPS_STORAGE_KEY, JSON.stringify(payload));
        }
      } catch {
        // Ignore quota exceeded.
      }
      return memoryStopsIndex;
    } catch {
      return [];
    }
  })().finally(() => {
    loadPromise = null;
  });

  return loadPromise;
}

function boundedEditDistance(a: string, b: string, maxDist = 2): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  const prev = Array.from({ length: lenB + 1 }, (_, j) => j);
  for (let i = 1; i <= lenA; i++) {
    const curr = [i];
    let rowMin = curr[0];
    for (let j = 1; j <= lenB; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr.push(val);
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
    for (let j = 0; j <= lenB; j++) prev[j] = curr[j];
  }
  return prev[lenB];
}

function resolveQueryTerms(rawQuery: string): {
  rawLower: string;
  searchTerms: string[];
  aliasExactTargets: Set<string>;
} {
  const rawLower = rawQuery.trim().toLowerCase();
  const terms = new Set<string>([rawLower]);
  const aliasExactTargets = new Set<string>();

  for (const entry of TOWN_ALIASES) {
    for (const alias of entry.aliases) {
      if (alias === rawLower) {
        aliasExactTargets.add(entry.canonicalAscii);
        terms.add(entry.canonicalAscii);
        entry.aliases.forEach((a) => terms.add(a));
      } else if (rawLower.length >= 2 && alias.startsWith(rawLower)) {
        terms.add(entry.canonicalAscii);
      } else if (
        rawLower.length >= 5 &&
        alias.length >= 5 &&
        boundedEditDistance(rawLower, alias, 2) <= 2
      ) {
        aliasExactTargets.add(entry.canonicalAscii);
        terms.add(entry.canonicalAscii);
      }
    }
  }

  return {
    rawLower,
    searchTerms: Array.from(terms).filter(Boolean),
    aliasExactTargets,
  };
}

/**
 * Ranks verified GTFS stops from character #1 using strict relevance priority:
 * 1. Exact stop name match
 * 2. Verified alternate spelling / Telugu alias exact match
 * 3. Prefix match (preferring major towns like Kadapa/Kambadur/Kalyandurgam cleanly)
 * 4. Word-prefix match
 * 5. Partial substring match
 * 6. Controlled fuzzy typo match (e.g. "Kamabadur" -> "Kambadur")
 */
export function searchIndexedStops(
  rawQuery: string,
  stops: readonly EnrichedStopOption[],
  limit = 10,
): EnrichedStopOption[] {
  const clean = rawQuery.trim();
  if (!clean || stops.length === 0) return [];

  const { rawLower, searchTerms, aliasExactTargets } = resolveQueryTerms(clean);
  const scored: Array<{ rank: number; hubBias: number; len: number; stop: EnrichedStopOption }> = [];

  for (const stop of stops) {
    const nameL = stop.stopName.toLowerCase();
    const teluguL = stop.teluguName?.toLowerCase() ?? '';
    const isHub = MAJOR_HUB_BIAS.has(nameL) ? 0 : 1;
    let rank = 99;

    if (nameL === rawLower || teluguL === rawLower) {
      rank = 1;
    } else if (aliasExactTargets.has(nameL)) {
      rank = 2;
    } else if (
      nameL.startsWith(rawLower) ||
      teluguL.startsWith(rawLower) ||
      searchTerms.some((term) => term !== rawLower && nameL.startsWith(term))
    ) {
      rank = nameL.startsWith(rawLower) ? 3 : 3.2;
    } else {
      const words = nameL.split(/[\s\-(),./]+/);
      if (words.some((w) => w.startsWith(rawLower))) {
        rank = 4;
      } else if (searchTerms.some((term) => term.length >= 2 && nameL.includes(term))) {
        rank = 5;
      } else if (rawLower.length >= 5) {
        const firstWord = words[0] ?? nameL;
        if (firstWord.length >= 5 && boundedEditDistance(rawLower, firstWord, 2) <= 2) {
          rank = 6;
        }
      }
    }

    if (rank < 99) {
      scored.push({
        rank,
        hubBias: isHub,
        len: stop.stopName.length,
        stop,
      });
    }
  }

  scored.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.hubBias !== b.hubBias) return a.hubBias - b.hubBias;
    if (a.len !== b.len) return a.len - b.len;
    return a.stop.stopName.localeCompare(b.stop.stopName);
  });

  return scored.slice(0, limit).map((item) => item.stop);
}
