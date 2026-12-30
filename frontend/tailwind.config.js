import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = (p) => path.resolve(__dirname, p).replace(/\\/g, '/');

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    root('./index.html'),
    root('./src/**/*.{ts,tsx}'),
    root('../admin/index.html'),
    root('../admin/src/**/*.{ts,tsx}'),
    root('../user/index.html'),
    root('../user/src/**/*.{ts,tsx}'),
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        slateInk: '#0f172a',
      },
      boxShadow: {
        soft: '0 2px 12px rgba(15, 23, 42, 0.06)',
        card: '0 1px 3px rgba(15, 23, 42, 0.05), 0 8px 24px rgba(15, 23, 42, 0.04)',
      },
    },
  },
  plugins: [],
};
