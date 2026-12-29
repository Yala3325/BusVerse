import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bv: {
          navy: '#071827',
          blue: '#0645E8',
          cyan: '#00B8CF',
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
