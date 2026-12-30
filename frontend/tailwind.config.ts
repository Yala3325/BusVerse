import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bv: {
          navy: '#061D34',
          blue: '#0952D9',
          cyan: '#00C6D7',
          orange: '#F97316',
          green: '#16A34A',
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
        sans: ['Inter', 'Noto Sans Telugu', 'system-ui', '-apple-system', 'sans-serif'],
        telugu: ['Noto Sans Telugu', 'Inter', 'sans-serif'],
      },
    },
  },
  plugins: [],
};

export default config;
