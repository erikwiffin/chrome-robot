/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/**/*.{html,ts,tsx}'],
  plugins: [require('daisyui')],
  daisyui: {
    themes: ['light'],
  },
}
