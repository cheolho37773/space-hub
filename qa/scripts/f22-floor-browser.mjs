import { runResourceBrowser } from './f22-browser.mjs';
await runResourceBrowser({ attempt: Number(process.argv[2]), scope: 'F22-FLOOR' });
