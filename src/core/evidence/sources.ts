// Free places to get POLICY evidence as Word (.docx) files that "Import many files" reads.
// Links only: the app never downloads evidence by itself.

export interface EvidenceSource {
  name: string;
  url: string;
  what: string;
}

export const FREE_EVIDENCE: EvidenceSource[] = [
  {
    name: 'openCaselist Open Evidence',
    url: 'https://opencaselist.com/openev',
    what: 'every summer camp’s policy files for the season, free with an account. Download a file or a whole camp and import the .zip.',
  },
  {
    name: 'openCaselist team wikis',
    url: 'https://opencaselist.com',
    what: 'what other policy teams have read this season (cites and open-sourced speech docs).',
  },
  {
    name: 'Urban debate league evidence (NUDL)',
    url: 'https://www.nashvilleurbandebate.org/resources/for-debaters',
    what: 'the National Urban Debate League’s policy core files and novice packet, shared as Google Docs. Use File → Download → Word.',
  },
];
