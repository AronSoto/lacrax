const REPO = 'https://github.com/Lacraxx/lacrax';

// The official program of GitHub, and how to install it.
export const GITHUB_CLI = 'https://cli.github.com';

// Where the code that GitHub CLI gives is pasted.
export const GITHUB_SIGN_IN = 'https://github.com/login/device';

export const RELEASES = `${REPO}/releases`;

export const releasePage = (version: string) => `${RELEASES}/tag/v${version}`;
