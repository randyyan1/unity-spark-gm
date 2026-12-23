/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.js'],
  theme: {
    extend: {
      fontFamily: {
        inter: ['Inter', 'system-ui', 'sans-serif'],
        lexend: ['Lexend', 'Inter', 'system-ui', 'sans-serif']
      },
      colors: {
        obs: {
          bg: '#090d16',
          panel: '#101827',
          card: '#152035',
          border: '#243452'
        },
        accent: {
          emerald: '#10b981',
          amber: '#f59e0b',
          sky: '#38bdf8',
          rose: '#f43f5e'
        }
      }
    }
  },
  plugins: []
};
