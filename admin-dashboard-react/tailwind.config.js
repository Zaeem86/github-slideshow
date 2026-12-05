/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './orbit.html', './src/**/*.{js,jsx}', './src-orbit/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      screens: { nav: '900px' },
      fontFamily: { sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'] },
      colors: {
        ink: 'var(--ink)', dim: 'var(--dim)', line: 'var(--line)', panel: 'var(--panel)',
        card: 'var(--card)', cardb: 'var(--cardb)', soft: 'var(--soft)',
        acc: '#3b6cff', oacc: 'var(--acc)', tile: 'var(--tile)', up: 'var(--up)', down: 'var(--down)', warn: '#f0a020'
      }
    }
  },
  plugins: []
};
