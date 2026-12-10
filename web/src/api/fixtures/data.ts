import type { components } from '../generated/openapi';

type Node = components['schemas']['Node'];
type PathNode = components['schemas']['PathNode'];

// Fixture-only value. The client never sends a corpus_id on v1 chat requests.
export const FIXTURE_CORPUS_ID = 'michigan-mcl-mcr';

export const fixtureNodes: Node[] = [
  {
    id: 'mcl-corpus',
    kind: 'Corpus',
    cite_key: 'MCL',
    title: 'Michigan Compiled Laws',
    corpus_id: FIXTURE_CORPUS_ID,
    version_tag: null,
    text: null,
    parent_id: null,
    source_uri: 'https://www.legislature.mi.gov/',
  },
  {
    id: 'mcl-ch-750',
    kind: 'Division',
    cite_key: 'MCL ch. 750',
    title: 'Crimes',
    corpus_id: FIXTURE_CORPUS_ID,
    version_tag: null,
    text: null,
    parent_id: 'mcl-corpus',
    source_uri: null,
  },
  {
    id: 'mcl-750-316',
    kind: 'Section',
    cite_key: 'MCL 750.316',
    title: 'First-degree murder',
    corpus_id: FIXTURE_CORPUS_ID,
    version_tag: '2024-1',
    text: 'A person who commits first-degree murder is guilty of a felony.',
    parent_id: 'mcl-ch-750',
    source_uri: 'https://www.legislature.mi.gov/mcl750316',
  },
  {
    id: 'mcr-corpus',
    kind: 'Corpus',
    cite_key: 'MCR',
    title: 'Michigan Court Rules',
    corpus_id: FIXTURE_CORPUS_ID,
    version_tag: null,
    text: null,
    parent_id: null,
    source_uri: 'https://courts.michigan.gov/',
  },
  {
    id: 'mcr-2',
    kind: 'Division',
    cite_key: 'MCR 2',
    title: 'Civil Procedure',
    corpus_id: FIXTURE_CORPUS_ID,
    version_tag: null,
    text: null,
    parent_id: 'mcr-corpus',
    source_uri: null,
  },
  {
    id: 'mcr-2-116',
    kind: 'CourtRule',
    cite_key: 'MCR 2.116',
    title: 'Summary disposition',
    corpus_id: FIXTURE_CORPUS_ID,
    version_tag: '2023-2',
    text: 'A party may move for summary disposition under this rule.',
    parent_id: 'mcr-2',
    source_uri: 'https://courts.michigan.gov/mcr2116',
  },
];

export function findNode(id: string): Node | undefined {
  return fixtureNodes.find((node) => node.id === id);
}

/** Root-to-leaf ancestor path; the node itself is last. */
export function pathForNode(id: string): PathNode[] {
  const chain: Node[] = [];
  let current = findNode(id);
  while (current) {
    chain.unshift(current);
    const parentId = current.parent_id;
    current = parentId ? findNode(parentId) : undefined;
  }
  return chain.map((node) => ({
    id: node.id,
    kind: node.kind,
    cite_key: node.cite_key,
    title: node.title,
  }));
}
