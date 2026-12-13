export const storageContract = 'v2-idb2-portable2-r02';
export const stableDatabase = 'private-fiction-v2-local';

export function releaseEnvironment(beta: boolean) {
  return {
    beta,
    base: beta ? '/beta/' : '/',
    name: beta ? 'Private Fiction Beta' : 'Private Fiction',
    database: beta ? 'private-fiction-v2-beta-local' : stableDatabase,
    driveNamespace: beta ? 'private-fiction-v2-beta/1' : 'private-fiction-v2/1',
    driveFilename: beta ? 'pf-v2-beta-' : 'pf-v2-',
    cachePrefix: beta ? 'private-fiction-v2-beta-shell-' : 'private-fiction-v2-shell-',
  };
}

export const environment = releaseEnvironment(typeof __BETA_BUILD__ !== 'undefined' && __BETA_BUILD__);
declare const __BETA_BUILD__: boolean;
