import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        sy: {
          primary: '#B83208',
          hover: '#962706',
          maroon: '#41091B',
          logoNavy: '#062654',
          logoOrange: '#B7350B',
          logoGreen: '#16853B',
          bg: '#FFF9F0',
          card: '#FFFAF3',
          border: '#E9DAC8',
          text: '#360B19',
          muted: '#65564F',
          live: '#15803D',
          selected: '#FCE1D6',
          route: '#C44317',
        },
        bv: {
          navy: '#41091B',
          blue: '#B83208',
          cyan: '#C44317',
          orange: '#B83208',
          green: '#15803D',
          bg: 'var(--bv-bg-primary)',
          surface: 'var(--bv-bg-secondary)',
          teal: 'var(--bv-accent-primary)',
          sky: 'var(--bv-accent-secondary)',
          text: 'var(--bv-text-main)',
          muted: 'var(--bv-text-muted)',
          warning: 'var(--bv-warning)',
          error: 'var(--bv-error)',
          border: 'var(--bv-border)',
        },
      },
      fontFamily: {
        serif: ['Merriweather', 'Lora', 'Noto Sans Telugu', 'Georgia', 'serif'],
        sans: ['Inter', 'Noto Sans Telugu', 'system-ui', '-apple-system', 'sans-serif'],
        telugu: ['Noto Sans Telugu', 'Inter', 'sans-serif'],
      },
    },
  },
  plugins: [],
};

export default config;
