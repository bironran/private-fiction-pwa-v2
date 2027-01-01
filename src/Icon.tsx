const paths = {
  settings: 'M10 2h4l.5 2.5 2 .9 2.1-1.3 2.8 2.8-1.3 2.1.9 2 2.5.5v4l-2.5.5-.9 2 1.3 2.1-2.8 2.8-2.1-1.3-2 .9L14 24h-4l-.5-2.5-2-.9-2.1 1.3-2.8-2.8L3.9 17l-.9-2-2.5-.5v-4L3 10l.9-2-1.3-2.1 2.8-2.8 2.1 1.3 2-.9L10 2Z M15 13a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  book: 'M12 6C9 3 5 3 2 4v15c4-1 7 0 10 2 3-2 6-3 10-2V4c-3-1-7-1-10 2v15',
  pencil: 'm16 4 4 4M4 20l1-5L17 3a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L9 19l-5 1Z',
  sparkles: 'M10 4c0 4-2 6-6 6 4 0 6 2 6 6 0-4 2-6 6-6-4 0-6-2-6-6ZM18 13v6m-3-3h6M17 2v4m-2-2h4',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4m-6-7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm4-4a4 4 0 0 1 0 8',
  fork: 'M6 7v3a3 3 0 0 0 3 3h3m6-6v3a3 3 0 0 1-3 3h-3v4M8 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm12 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM14 19a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  copy: 'M7 17H4V3h12v3M8 7h12v14H8z',
  cloud: 'M18 18H6a4 4 0 1 1 .7-7.9A6 6 0 0 1 18 9.5a4.3 4.3 0 0 1 0 8.5Z',
  cloudAlert: 'M8 18H6a4 4 0 1 1 .7-7.9A6 6 0 1 1 18 18h-2m-4-6v4m0 3v.1',
  database: 'M20 6c0 2-3.6 3.5-8 3.5S4 8 4 6s3.6-3.5 8-3.5S20 4 20 6ZM4 6v12c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5V6M4 12c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5',
  activity: 'M2 12h5l3-7 4 14 3-7h5',
  close: 'M6 6l12 12M18 6 6 18',
  folder: 'M3 5h6l2 3h10v11H3z',
  folderMinus: 'M3 5h6l2 3h10v11H3zM9 14h6',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zm7 4v3',
  key: 'M10 14 20 4l2 2-2 2 1 1-3 3-1-1-5 5m0 1a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z',
  conversation: 'M3 4h18v13H8l-5 4z',
  bulb: 'M9 18h6m-5 3h4M8 16a6 6 0 1 1 8 0',
  chevron: 'm9 5 7 7-7 7',
  down: 'M12 4v15m-5-5 5 5 5-5',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1m0-14-1 1M6 18l-1 1',
  moon: 'M20.6 14.2A8.8 8.8 0 0 1 9.8 3.4a9 9 0 1 0 10.8 10.8Z',
  wifi: 'M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0m-11 4a6 6 0 0 1 8 0m-4 4v.1',
};

export type IconName = keyof typeof paths;
export function Icon({ name }: { name: IconName }) {
  return <svg className="outline-icon" aria-hidden="true" viewBox={name === 'settings' ? '-1 0 26 26' : '0 0 24 24'}
    width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}
