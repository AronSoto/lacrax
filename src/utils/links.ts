const REPO = 'https://github.com/Lacraxx/lacrax';

export const RELEASES = `${REPO}/releases`;

export const releasePage = (version: string) => `${RELEASES}/tag/v${version}`;
