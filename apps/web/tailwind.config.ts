import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        sea: {
          DEFAULT: '#0a4f6e',
          light: '#1a7fa8',
          dark: '#063545',
        },
        gold: {
          DEFAULT: '#d4a017',
          light: '#f0c040',
          dark: '#a07810',
        },
        crimson: {
          DEFAULT: '#c0392b',
          light: '#e74c3c',
          dark: '#922b21',
        },
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};

export default config;
