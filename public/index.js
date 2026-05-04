// Firebase configuration
const firebaseConfig = {
    apiKey: "AIzaSyB6cP629yhHuUzfed7rM_U_XhX9sw74rAA",
    authDomain: "mysite-20444.firebaseapp.com",
    projectId: "mysite-20444",
    storageBucket: "mysite-20444.firebasestorage.app",
    messagingSenderId: "1525041896",
    appId: "1:1525041896:web:7c97cbabe8ff02a9aa975d",
    measurementId: "G-HZHN3MG9QB"
};

// Initialize Firebase
firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();
const auth = firebase.auth();

// Game state
let gameState = {
    bonuses: 0,
    level: 1,
    clicksToNextLevel: 15000,
    totalClicks: 0,
    manualClicks: 0,
    clickPower: 1,
    autoClicker: 0,
    username: "Гость",
    userId: null,
};

// DOM Elements
const bonusCountEl = document.getElementById('bonusCount');
const levelCountEl = document.getElementById('levelCount');
const xpCountEl = document.getElementById('xpCount');
const levelProgressEl = document.getElementById('levelProgress');
const levelProgressTextEl = document.getElementById('levelProgressText');
const clickButtonEl = document.getElementById('clickButton');
const shopItemsEl = document.getElementById('shopItems');
const loginBtnEl = document.getElementById('loginBtn');
const registerBtnEl = document.getElementById('registerBtn');
const logoutBtnEl = document.getElementById('logoutBtn');
const authSectionEl = document.getElementById('authSection');
const userSectionEl = document.getElementById('userSection');
const usernameEl = document.getElementById('username');
const loginModalEl = document.getElementById('loginModal');
const registerModalEl = document.getElementById('registerModal');
const closeModalButtons = document.querySelectorAll('.close-modal');
const tabs = document.querySelectorAll('.tab');
const tabContents = document.querySelectorAll('.tab-content');
const loginSubmitEl = document.getElementById('loginSubmit');
const registerSubmitEl = document.getElementById('registerSubmit');

let unsubscribe;

document.addEventListener('DOMContentLoaded', () => {
    auth.onAuthStateChanged(user => {
        if (user) {
            // User is signed in.
            gameState.userId = user.uid;
            gameState.username = user.displayName || "Гость";
            if (unsubscribe) unsubscribe();
            unsubscribe = db.collection('users').doc(user.uid).onSnapshot(doc => {
                if (doc.exists) {
                    const data = doc.data();
                    gameState = { ...gameState, ...data };
                }
                updateUI();
            });
            authSectionEl.style.display = 'none';
            userSectionEl.style.display = 'flex';
        } else {
            // User is signed out.
            if (unsubscribe) unsubscribe();
            gameState.userId = null;
            gameState.username = "Гость";
            gameState.bonuses = 0;
            gameState.level = 1;
            // ... reset other game state properties
            authSectionEl.style.display = 'flex';
            userSectionEl.style.display = 'none';
        }
        updateUI();
    });

    clickButtonEl.addEventListener('click', handleClick);
    loginBtnEl.addEventListener('click', () => showModal(loginModalEl));
    registerBtnEl.addEventListener('click', () => showModal(registerModalEl));
    logoutBtnEl.addEventListener('click', handleLogout);
    loginSubmitEl.addEventListener('click', handleLogin);
    registerSubmitEl.addEventListener('click', handleRegister);
    closeModalButtons.forEach(button => {
        button.addEventListener('click', () => {
            closeModal(button.closest('.modal'));
        });
    });

    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            const target = document.querySelector(tab.dataset.tab);
            tabContents.forEach(tc => tc.classList.remove('active'));
            target.classList.add('active');
        });
    });

    startAutoClicker();
    renderShopItems();
});

function updateUI() {
    bonusCountEl.textContent = Math.round(gameState.bonuses);
    levelCountEl.textContent = gameState.level;
    xpCountEl.textContent = `${gameState.manualClicks}/${gameState.clicksToNextLevel}`;
    const progress = (gameState.manualClicks / gameState.clicksToNextLevel) * 100;
    levelProgressEl.style.width = `${progress}%`;
    levelProgressTextEl.textContent = `${Math.round(progress)}%`;
    usernameEl.textContent = gameState.username;
}

function handleClick() {
    gameState.bonuses += gameState.clickPower;
    gameState.manualClicks++;
    gameState.totalClicks++;
    checkLevelUp();
    updateUI();
    saveGameState();
}

function checkLevelUp() {
    if (gameState.manualClicks >= gameState.clicksToNextLevel) {
        gameState.level++;
        gameState.manualClicks = 0;
        gameState.clicksToNextLevel = Math.floor(gameState.clicksToNextLevel * 1.5);
    }
}

function startAutoClicker() {
    setInterval(() => {
        gameState.bonuses += gameState.autoClicker;
        updateUI();
        saveGameState();
    }, 1000);
}

function saveGameState() {
    if (gameState.userId) {
        db.collection('users').doc(gameState.userId).set(gameState, { merge: true });
    }
}

const shopItems = [
    { id: 'autoClicker1', name: 'Auto Clicker', cost: 10, value: 1, type: 'autoClicker' },
    { id: 'clickPower1', name: 'Click Power', cost: 10, value: 1, type: 'clickPower' }
];

function renderShopItems() {
    shopItemsEl.innerHTML = '';
    shopItems.forEach(item => {
        const itemEl = document.createElement('div');
        itemEl.className = 'shop-item';
        itemEl.innerHTML = `
            <h3>${item.name}</h3>
            <p>Cost: ${item.cost} bonuses</p>
        `;
        itemEl.addEventListener('click', () => buyItem(item));
        shopItemsEl.appendChild(itemEl);
    });
}

function buyItem(item) {
    if (gameState.bonuses >= item.cost) {
        gameState.bonuses -= item.cost;
        if (item.type === 'autoClicker') {
            gameState.autoClicker += item.value;
        } else if (item.type === 'clickPower') {
            gameState.clickPower += item.value;
        }
        updateUI();
        saveGameState();
    } else {
        alert('Not enough bonuses!');
    }
}

function showModal(modal) {
    modal.style.display = 'block';
}

function closeModal(modal) {
    modal.style.display = 'none';
}

function handleLogin() {
    const email = document.getElementById('loginEmail').value;
    const password = document.getElementById('loginPassword').value;
    auth.signInWithEmailAndPassword(email, password)
        .catch(error => console.error(error));
    closeModal(loginModalEl);
}

function handleRegister() {
    const email = document.getElementById('registerEmail').value;
    const password = document.getElementById('registerPassword').value;
    const username = document.getElementById('registerUsername').value;
    auth.createUserWithEmailAndPassword(email, password)
        .then(userCredential => {
            const user = userCredential.user;
            user.updateProfile({
                displayName: username
            }).then(() => {
                const userDoc = {
                    ...gameState,
                    username,
                    userId: user.uid
                };
                db.collection('users').doc(user.uid).set(userDoc);
            });
        })
        .catch(error => console.error(error));
    closeModal(registerModalEl);
}

function handleLogout() {
    auth.signOut();
}
