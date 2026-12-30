import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        mm: {
          primary: '#0045EE',
          hover: '#0039CC',
          navy: '#081733',
          bg: '#F8FAFC',
          body: '#253858',
          muted: '#64748B',
          border: '#DCE3ED',
          lightBlue: '#EAF3FF',
          live: '#16A34A',
          liveBg: '#DCFCE7',
          warning: '#F97316',
          error: '#DC2626',
          halo: '#00DCC8',
          logoAccent: '#00D6B2',
        },
        bv: {
          navy: '#081733',
          blue: '#0045EE',
          cyan: '#00DCC8',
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
