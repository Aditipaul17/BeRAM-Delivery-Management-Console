/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Poppins', 'system-ui', 'sans-serif'],
        display: ['Poppins', 'Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        coral: {
          50: '#FDF2F4',
          100: '#FCE4E8',
          200: '#F9C9D2',
          400: '#EE7488',
          500: '#E8556D',
          600: '#D63D57',
        },
        lavender: {
          50: '#F8F8FC',
          100: '#F4F4FA',
          200: '#E9E9F4',
        },
      },
      boxShadow: {
        soft: '0 4px 20px -2px rgba(30, 32, 62, 0.06)',
        card: '0 2px 12px rgba(30, 32, 62, 0.05)',
        coral: '0 8px 20px -4px rgba(232, 85, 109, 0.42)',
      },
    },
  },
  plugins: [],
};
