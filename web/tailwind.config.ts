import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        cream: 'var(--cream)',
        espresso: 'var(--espresso)',
        cocoa: 'var(--cocoa)',
        amberInk: 'var(--amber)',
        backdrop: 'var(--backdrop)',
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-jetbrains-mono)', 'monospace'],
      },
      borderRadius: {
        m3: '24px',
      },
    },
  },
  plugins: [],
};

export default config;
