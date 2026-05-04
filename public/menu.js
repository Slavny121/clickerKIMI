document.addEventListener('DOMContentLoaded', () => {
    // --- DOM Elements ---
    const card = document.getElementById('card');
    const backTitle = document.getElementById('back-title');
    const backContent = document.getElementById('back-content');
    const menuAuthButtons = document.getElementById('menuAuthButtons');
    const menuUserSection = document.getElementById('menuUserSection');
    const menuUsername = document.getElementById('menuUsername');
    const startBtnText = document.getElementById('startBtnText');
    const languageSelect = document.getElementById('languageSelect');
    const loginSubmitBtn = document.getElementById('loginSubmitBtn');
    const registerSubmitBtn = document.getElementById('registerSubmitBtn');
    const loginModal = document.getElementById('loginModal');
    const registerModal = document.getElementById('registerModal');
    const loadingOverlay = document.getElementById('loading-overlay');
    const audio = document.getElementById('menu-audio');
    
    // --- Firebase Config ---
    const firebaseConfig = {
        apiKey: "AIzaSyB6cP629yhHuUzfed7rM_U_XhX9sw74rAA",
        authDomain: "mysite-20444.firebaseapp.com",
        projectId: "mysite-20444",
        storageBucket: "mysite-20444.firebasestorage.app",
        messagingSenderId: "1525041896",
        appId: "1:1525041896:web:7c97cbabe8ff02a9aa975d",
        measurementId: "G-HZHN3MG9QB"
    };
    firebase.initializeApp(firebaseConfig);
    const auth = firebase.auth();
    const db = firebase.firestore();

    let hasInteracted = false;
    let translations = {};

    // --- Functions ---
    async function setLanguage(lang) {
        try {
            const response = await fetch(`lang/${lang}.json`);
            translations = await response.json();
            document.querySelectorAll('[data-i18n]').forEach(el => {
                const key = el.dataset.i18n;
                if (translations[key]) {
                    el.textContent = translations[key];
                }
            });
            document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
                const key = el.dataset.i18nPlaceholder;
                if (translations[key]) {
                    el.placeholder = translations[key];
                }
            });
             document.querySelectorAll('[data-i18n-title]').forEach(el => {
                const key = el.dataset.i18nTitle;
                if (translations[key]) {
                    el.title = translations[key];
                }
            });
            localStorage.setItem('language', lang);
            document.documentElement.lang = lang; // Update the lang attribute of the html tag
        } catch (error) {
            console.error(`Could not load language: ${lang}`, error);
        }
    }
    const playMusic = () => {
        if (!hasInteracted || !audio) return;
        const musicVolume = localStorage.getItem('musicVolume') || 50;
        audio.volume = musicVolume / 100;
        audio.play().catch(e => console.error("Audio play failed:", e));
    };

    document.body.addEventListener('click', () => {
        if (!hasInteracted) {
            hasInteracted = true;
            playMusic();
        }
    }, { once: true });


    const showModal = (modal) => modal.classList.add('show');
    const closeModals = () => document.querySelectorAll('.modal').forEach(m => m.classList.remove('show'));
    const flipCard = () => card.classList.add('flipped');
    const flipCardBack = () => card.classList.remove('flipped');

    const startGame = async () => {
        const user = auth.currentUser;
        if (!user) {
            return handleAnonLogin().then(() => {
                // Retry after anonymous login
                setTimeout(startGame, 1000);
            });
        }

        if (loadingOverlay) loadingOverlay.style.display = 'flex';

        try {
            console.log("[Menu] Ensuring user profile exists on server...");
            const serverResult = await createUserOnServer({
                uid: user.uid,
                email: user.email,
                username: user.displayName,
                isAnonymous: user.isAnonymous
            });

            if (!serverResult.success) {
                throw new Error(serverResult.error || "Failed to create/fetch user profile.");
            }

            const userData = serverResult.data;
            const isOwner = userData && (userData.role === 'owner' || userData.hasAccess);
            const isMasterOwner = user.uid === '1tvVaYOTnMZ2jLC1vnc8Gnoswuw1' || user.email === 'test@gmail.com';
            
            if (isMasterOwner || isOwner) {
                console.log("[Menu] Access granted, redirecting to game...");
                window.location.href = 'index.html';
            } else {
                if (loadingOverlay) loadingOverlay.style.display = 'none';
                showModal(document.getElementById('accessKeyModal'));
            }
        } catch (error) {
            console.error("[Menu] Error during start game:", error);
            if (loadingOverlay) loadingOverlay.style.display = 'none';
            alert(`Ошибка при запуске игры: ${error.message}`);
        }
    };

    const submitAccessKey = async () => {
        const user = auth.currentUser;
        const keyInput = document.getElementById('accessKeyInput');
        const feedbackEl = document.getElementById('accessKeyFeedback');
        const submitBtn = document.getElementById('submitAccessKeyBtn');
        
        // Normalize key: remove spaces, convert to uppercase
        let key = keyInput.value.trim().toUpperCase().replace(/\s/g, '');
        
        // If key has dashes, also try without dashes
        const keyWithoutDashes = key.replace(/-/g, '');
        
        if (!user || !key) {
            feedbackEl.textContent = translations['error_enter_key'] || 'Сначала введите ключ.';
            return;
        }

        submitBtn.disabled = true;
        feedbackEl.style.color = '#d1d1d1';
        feedbackEl.textContent = translations['info_checking_key'] || 'Проверка ключа...';

        try {
            // Try to find key by both formats (with and without dashes)
            let keyQuery = await db.collection('accessKeys').where('key', '==', key).limit(1).get();
            
            // If not found with dashes, try without dashes
            if (keyQuery.empty && key.includes('-')) {
                keyQuery = await db.collection('accessKeys').where('key', '==', keyWithoutDashes).limit(1).get();
            }
            
            // Also try the other way around
            if (keyQuery.empty && !key.includes('-')) {
                // Format as XXXXX-XXXXX-XXXXX-XXXXX-XXXXX
                const formattedKey = key.match(/.{1,5}/g)?.join('-') || key;
                keyQuery = await db.collection('accessKeys').where('key', '==', formattedKey).limit(1).get();
            }

            if (keyQuery.empty) {
                throw new Error(translations['error_invalid_key'] || 'Неверный или уже использованный ключ.');
            }

            const keyDoc = keyQuery.docs[0];
            const keyData = keyDoc.data();

            if (keyData.status !== 'available') {
                throw new Error(translations['error_key_used'] || 'Этот ключ уже был использован.');
            }

            const batch = db.batch();

            const keyRef = keyDoc.ref;
            batch.update(keyRef, {
                status: 'activated',
                activatedBy: user.uid,
                activatedAt: firebase.firestore.FieldValue.serverTimestamp()
            });

            const userRef = db.collection('users').doc(user.uid);
            batch.update(userRef, { hasAccess: true });

            await batch.commit();

            feedbackEl.style.color = '#4caf50';
            feedbackEl.textContent = translations['info_key_success'] || 'Ключ принят! Загрузка...';
            setTimeout(startGame, 1000);

        } catch (error) {
            console.error("Error validating access key:", error);
            feedbackEl.style.color = '#ff6b6b';
            feedbackEl.textContent = error.message;
            submitBtn.disabled = false;
        }
    };

    const fetchLeaderboard = async () => {
        try {
            const snapshot = await db.collection('leaderboards_general').orderBy('score', 'desc').limit(10).get();
            if (snapshot.empty) return '<p>Таблица лидеров пока пуста.</p>';
            const data = snapshot.docs.map(doc => doc.data());
            return data.map((player, index) => `
                <div class="leaderboard-item">
                    <span class="rank">#${index + 1}</span>
                    <span class="name">${player.name || 'Аноним'}</span>
                    <span class="score">${(player.score || 0).toLocaleString('ru-RU')} VIRT</span>
                </div>`).join('');
        } catch (error) {
            console.error('Error fetching leaderboard:', error);
            return '<p style="color: #ff6b6b;">Ошибка при загрузке данных.</p>';
        }
    };

    const fetchPatchNotes = async () => {
        try {
            const response = await fetch('patch_notes.json');
             if (!response.ok) return '<p style="color: #ff6b6b;">Не удалось загрузить список обновлений.</p>';
            const data = await response.json();
            
            // Render the new JSON structure
            let html = `<div class="patch-notes-container">`;
            
            // Header
            html += `
                <div class="patch-header">
                    <h2>${data.title}</h2>
                    <p class="patch-date">Версия: ${data.version} | Дата: ${data.date}</p>
                </div>
            `;
            
            // Sections
            data.sections.forEach(section => {
                html += `
                    <div class="patch-section">
                        <h3>${section.title}</h3>
                `;
                
                if (section.items) {
                    html += '<div class="patch-items">';
                    section.items.forEach(item => {
                        html += `
                            <div class="patch-item">
                                <h4>${item.category}</h4>
                                <p>${item.description}</p>
                            </div>
                        `;
                    });
                    html += '</div>';
                }
                
                if (section.content) {
                    html += `<p class="patch-content">${section.content}</p>`;
                }
                
                html += '</div>';
            });
            
            // Footer
            if (data.footer) {
                html += `<div class="patch-footer"><p>${data.footer}</p></div>`;
            }
            
            html += '</div>';
            return html;
            
        } catch (error) {
            console.error('Error fetching patch notes:', error);
            return '<p style="color: #ff6b6b;">Ошибка при загрузке данных.</p>';
        }
    };

    const showScreen = async (screen) => {
        flipCard();
        backContent.innerHTML = '<div class="gold-loader" style="margin: 40px auto;"></div>';
        let content = '';
        switch(screen) {
            case 'leaders':
                backTitle.textContent = 'ЛИДЕРЫ';
                content = `<div style="display: flex; flex-direction: column; gap: 10px;">${await fetchLeaderboard()}</div>`;
                break;
            case 'patchNotes':
                backTitle.textContent = 'СПИСОК ОБНОВЛЕНИЙ';
                content = await fetchPatchNotes();
                break;
            case 'help':
                backTitle.textContent = 'ПОМОЩЬ';
                content = `
                    <h3>ОТ РАЗРАБОТЧИКА (AMORAL.STRIV)</h3>
                    <p>Привет! Спасибо, что играешь в мой проект. Я вложил в него много сил и идей. Если у тебя возникли проблемы, вопросы или предложения, не стесняйся обращаться в раздел "Тикеты". Я стараюсь отвечать всем.</p>
                    <h3>ОСНОВЫ ИГРЫ</h3>
                    <p><strong>Цель:</strong> Кликай по центральной кнопке, чтобы зарабатывать <strong>Бонусы</strong>. Инвестируй их в улучшения в <strong>Магазине</strong>, чтобы увеличить свой доход за клик и пассивный доход (авто-кликеры).</p>
                    <h3>ВАЛЮТЫ</h3>
                    <ul>
                        <li><strong>Бонусы:</strong> <i class="fas fa-coins"></i> Основная валюта для покупки улучшений.</li>
                        <li><strong>VIRT:</strong> <i class="fas fa-gem"></i> Премиум-валюта. Выпадает с шансом при клике. Нужна для покупки VIP-предметов и активации некоторых навыков.</li>
                        <li><strong>Звезды:</strong> <i class="fas fa-star"></i> Донат-валюта. Получается за поддержку проекта или за высокие места в лидербордах. Тратится в специальном магазине на редкие ресурсы.</li>
                        <li><strong>Очки Навыков:</strong> <i class="fas fa-brain"></i> Выдаются за повышение уровня. Необходимы для изучения навыков в Древе.</li>
                    </ul>
                    <h3>КЛЮЧЕВЫЕ МЕХАНИКИ</h3>
                    <p><strong>Уровни:</strong> Кликай, чтобы получать опыт. Каждый новый уровень дает Очки Навыков и открывает доступ к новым возможностям.</p>
                    <p><strong>Древо Навыков:</strong> Уникальная система прогрессии. Вкладывай Очки Навыков, чтобы изучать новые пассивные и активные способности. Некоторые навыки открывают новые ветки для изучения. Скрытые навыки появятся только после изучения их предшественников.</p>
                    <p><strong>Квесты:</strong> Выполняй ежедневные и еженедельные задания, чтобы получать ценные награды. Новый набор квестов появляется каждый день и каждую неделю.</p>
                    <p><strong>Лидерборды:</strong> Соревнуйся с другими игроками! Еженедельные и ежемесячные лидерборды сбрасываются, а лучшие игроки получают щедрые награды в виде Звезд и других ресурсов.</p>
                    <p><strong>Черный рынок:</strong> Секретный магазин с редкими и ограниченными по времени товарами. Ассортимент обновляется раз в 24 часа. Успей купить эксклюзив!</p>
                    <p><strong>Кастомизация:</strong> В профиле ты можешь сменить аватар, а также применить уникальные косметические предметы: рамки, титулы, стили для ника и многое другое.</p>
                    <p><strong>Тикеты:</strong> Если столкнулся с проблемой или хочешь что-то предложить, создай тикет. Администрация обязательно его рассмотрит.</p>
                `;
                break;
        }
        backContent.innerHTML = content;

        if (screen === 'patchNotes') {
            document.querySelectorAll('.patch-note-header').forEach(header => {
                header.addEventListener('click', () => {
                    header.parentElement.classList.toggle('expanded');
                });
            });
        }
    };

    const createUserOnServer = async (userData) => {
        try {
            console.log("[Menu] Calling /api/create-user...");
            const response = await fetch('/api/create-user', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(userData)
            });
            const result = await response.json();
            if (!result.success) throw new Error(result.error);
            return result;
        } catch (error) {
            console.error('[Menu] Error creating user on server:', error);
            return { success: false, error: error.message };
        }
    };

    const handleLogin = async () => {
        const email = document.getElementById('loginEmail').value;
        const password = document.getElementById('loginPassword').value;
        if (!email || !password) return console.error("Заполните все поля");
        try {
            await auth.signInWithEmailAndPassword(email, password);
            closeModals();
        } catch (error) { console.error(`Ошибка входа: ${error.message}`); }
    };

    const handleRegister = async () => {
        const username = document.getElementById('registerUsername').value;
        const email = document.getElementById('registerEmail').value;
        const password = document.getElementById('registerPassword').value;
        if (!username || !email || !password) return console.error("Заполните все поля");
        if (password.length < 6) return console.error("Пароль должен содержать не менее 6 символов");
        try {
            const userCredential = await auth.createUserWithEmailAndPassword(email, password);
            await userCredential.user.updateProfile({ displayName: username });
            const serverResult = await createUserOnServer({ uid: userCredential.user.uid, email: email, username: username, isAnonymous: false });
            if (serverResult.success) closeModals();
        } catch (error) { console.error(`Ошибка регистрации: ${error.message}`); }
    };

    const handleAnonLogin = async () => {
        try {
            const userCredential = await auth.signInAnonymously();
            const user = userCredential.user;
            if (!user || !user.uid) {
                throw new Error("Firebase auth returned a user object without a UID.");
            }
            const serverResult = await createUserOnServer({ uid: user.uid, isAnonymous: true });
            if (!serverResult || !serverResult.success) {
                 const errorMessage = serverResult ? serverResult.error : "Unknown server error.";
                 throw new Error(errorMessage);
            }
        } catch (error) {
            console.error(`Ошибка анонимного входа: ${error.message}`);
        }
    };

    const handleLogout = async () => {
        try { await auth.signOut(); }
        catch (error) { console.error(`Ошибка выхода: ${error.message}`); }
    };

    auth.onAuthStateChanged(async user => {
        if (user) {
            menuAuthButtons.style.display = 'none';
            menuUserSection.style.display = 'flex';
            menuUsername.textContent = user.displayName || (user.isAnonymous ? 'Guest' : user.email.split('@')[0]);

            try {
                const userDoc = await db.collection('users').doc(user.uid).get();
                if (userDoc.exists) {
                    if (!userDoc.data().isBlocked) {
                         startBtnText.setAttribute('data-i18n', 'continue_game');
                    } else {
                        await auth.signOut();
                    }
                }
            } catch (error) {
                console.error("Failed to verify user on server:", error);
            }

        } else {
            menuAuthButtons.style.display = 'flex';
            menuUserSection.style.display = 'none';
            startBtnText.setAttribute('data-i18n', 'start_game');
        }
        setLanguage(localStorage.getItem('language') || 'ru');
    });

    const initialLang = localStorage.getItem('language') || 'ru';
    languageSelect.value = initialLang;
    setLanguage(initialLang);

    document.getElementById('startGameBtn').addEventListener('click', startGame);
    document.getElementById('leadersBtn').addEventListener('click', () => showScreen('leaders'));
    document.getElementById('patchNotesBtn').addEventListener('click', () => showScreen('patchNotes'));
    document.getElementById('settingsBtn').addEventListener('click', () => {
        const settingsModal = document.getElementById('settingsModal');
        document.getElementById('soundVolume').value = localStorage.getItem('soundVolume') || 75;
        document.getElementById('soundVolumeValue').textContent = `${localStorage.getItem('soundVolume') || 75}%`;
        document.getElementById('musicVolume').value = localStorage.getItem('musicVolume') || 50;
        document.getElementById('musicVolumeValue').textContent = `${localStorage.getItem('musicVolume') || 50}%`;
        document.getElementById('disableAnimations').checked = localStorage.getItem('disableAnimations') === 'true';
        document.getElementById('showParticles').checked = localStorage.getItem('showParticles') !== 'false';
        document.getElementById('showHoverClick').checked = localStorage.getItem('showHoverClick') === 'true';
        document.getElementById('disableGlitchEffect').checked = localStorage.getItem('disableGlitchEffect') === 'true';
        document.getElementById('disableAnimatedBg').checked = localStorage.getItem('disableAnimatedBg') === 'true';
        document.getElementById('hideLeaderboardAvatars').checked = localStorage.getItem('hideLeaderboardAvatars') === 'true';
        showModal(settingsModal);
    });
    document.getElementById('helpBtn').addEventListener('click', () => showScreen('help'));
    document.getElementById('backBtn').addEventListener('click', flipCardBack);
    document.getElementById('menuLoginBtn').addEventListener('click', () => showModal(loginModal));
    document.getElementById('menuRegisterBtn').addEventListener('click', () => showModal(registerModal));
    document.getElementById('menuAnonBtn').addEventListener('click', handleAnonLogin);
    document.getElementById('menuLogoutBtn').addEventListener('click', handleLogout);
    loginSubmitBtn.addEventListener('click', handleLogin);
    registerSubmitBtn.addEventListener('click', handleRegister);
    document.getElementById('submitAccessKeyBtn').addEventListener('click', submitAccessKey);
    loginModal.querySelector('.close-modal').addEventListener('click', closeModals);
    registerModal.querySelector('.close-modal').addEventListener('click', closeModals);

    const settingsModal = document.getElementById('settingsModal');
    const soundVolumeSlider = document.getElementById('soundVolume');
    const musicVolumeSlider = document.getElementById('musicVolume');
    const soundVolumeValue = document.getElementById('soundVolumeValue');
    const musicVolumeValue = document.getElementById('musicVolumeValue');
    const disableAnimationsToggle = document.getElementById('disableAnimations');
    const showParticlesToggle = document.getElementById('showParticles');
    const showHoverClickToggle = document.getElementById('showHoverClick');
    const disableGlitchEffectToggle = document.getElementById('disableGlitchEffect');
    const disableAnimatedBgToggle = document.getElementById('disableAnimatedBg');
    const hideLeaderboardAvatarsToggle = document.getElementById('hideLeaderboardAvatars');
    const saveSettingsBtn = document.getElementById('saveSettingsBtn');

    settingsModal.querySelector('.close-modal').addEventListener('click', closeModals);

    soundVolumeSlider.addEventListener('input', (e) => {
        soundVolumeValue.textContent = `${e.target.value}%`;
    });

    musicVolumeSlider.addEventListener('input', (e) => {
        musicVolumeValue.textContent = `${e.target.value}%`;
        if (audio) audio.volume = e.target.value / 100;
    });

    saveSettingsBtn.addEventListener('click', () => {
        localStorage.setItem('soundVolume', soundVolumeSlider.value);
        localStorage.setItem('musicVolume', musicVolumeSlider.value);
        localStorage.setItem('disableAnimations', disableAnimationsToggle.checked);
        localStorage.setItem('showParticles', showParticlesToggle.checked);
        localStorage.setItem('showHoverClick', showHoverClickToggle.checked);
        localStorage.setItem('disableGlitchEffect', disableGlitchEffectToggle.checked);
        localStorage.setItem('disableAnimatedBg', disableAnimatedBgToggle.checked);
        localStorage.setItem('hideLeaderboardAvatars', hideLeaderboardAvatarsToggle.checked);
        
        const selectedLang = languageSelect.value;
        localStorage.setItem('language', selectedLang);
        setLanguage(selectedLang);

        console.log(translations['settings_saved'] || "Настройки сохранены!");
        closeModals();
    });

    languageSelect.addEventListener('change', (e) => {
        setLanguage(e.target.value);
    });
});