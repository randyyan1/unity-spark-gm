// Colours point at the custom properties in styles/app.css, which take on the user's club.
const themed = name => `color-mix(in srgb, var(${name}) calc(<alpha-value> * 100%), transparent)`;

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.js'],
  theme: {
    borderRadius: {
      none: '0',
      sm: '1px',
      DEFAULT: '2px',
      md: '2px',
      lg: '2px',
      xl: '2px',
      '2xl': '2px',
      full: '9999px'
    },
    extend: {
      fontFamily: {
        inter: ['Inter', 'system-ui', 'sans-serif'],
        lexend: ['Barlow Condensed', 'Arial Narrow', 'sans-serif'],
        display: ['Barlow Condensed', 'Arial Narrow', 'sans-serif']
      },
      fontSize: {
        xs: ['13px', '18px'],
        sm: ['14.5px', '20px']
      },
      colors: {
        obs: {
          bg: themed('--bg'),
          panel: themed('--panel'),
          card: themed('--raised'),
          border: themed('--line')
        },
        slate: {
          100: '#f4f4f2',
          200: '#e3e3e0',
          300: '#cacac8',
          400: '#a6a6a8',
          500: '#8c8c90',
          950: '#0d0d10'
        },
        emerald: {
          300: '#6fdc8c',
          400: '#42c96a',
          500: '#2fb457'
        }
      }
    }
  },
  plugins: []
};
