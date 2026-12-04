/** @type {import('tailwindcss').Config} */
// Identidade "Lastro": petróleo (marca) + lacre (acento) + tinta (texto). Uma única grotesca (Archivo).
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}', '../src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Archivo', 'system-ui', 'Segoe UI', 'Arial', 'sans-serif']
      },
      colors: {
        // "brand" é usado pelas telas compartilhadas com o app desktop: aqui vira o petróleo da marca
        brand: { 50: '#eef6f7', 100: '#d3e8eb', 200: '#a9d0d6', 500: '#1d7a8a', 600: '#136474', 700: '#0f5160', 900: '#0a2f38' },
        lacre: { 50: '#fdf0ec', 500: '#E4572E', 600: '#c8441d' },
        tinta: '#0d1b1e',
        papel: '#f6f4ef'
      }
    }
  },
  plugins: []
}
