/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}', '../src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { 50: '#eef4ff', 100: '#d9e6ff', 500: '#2f6df6', 600: '#1f5ae0', 700: '#1847b4', 900: '#0f2a6b' }
      }
    }
  },
  plugins: []
}
