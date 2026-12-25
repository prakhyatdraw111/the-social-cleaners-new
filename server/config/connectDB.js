// Import the functions you need from the SDKs you need
const { initializeApp } = require("firebase/app");
const { getAnalytics } = require("firebase/analytics");
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyCKd6rqtMjq-thdPZi4oKDiYcdxCBZw52c",
  authDomain: "my-awesome-project-id-cd281.firebaseapp.com",
  projectId: "my-awesome-project-id-cd281",
  storageBucket: "my-awesome-project-id-cd281.firebasestorage.app",
  messagingSenderId: "893771932284",
  appId: "1:893771932284:web:391c284d95438261d39ff9",
  measurementId: "G-DW58HEBZ8N"
};

// Initialize Firebase
const db = initializeApp(firebaseConfig);

module.exports = { db };