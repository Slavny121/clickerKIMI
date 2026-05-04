function updateUI(player) {
  // ... (код для обновления других элементов интерфейса в меню индекса) ...

  displaySticker(player, 'index-sticker-container'); // Отображаем стикер в меню индекса
}

function updateProfile(player) {
  // ... (код для обновления других элементов интерфейса в профиле) ...

  displaySticker(player, 'profile-sticker-container'); // Отображаем стикер в профиле
}

function updateLeaderboard(players) {
  // ... (код для обновления других элементов интерфейса в лидерборде) ...

  players.forEach(player => {
    displaySticker(player, `leaderboard-sticker-container-${player.id}`); // Отображаем стикер в лидерборде для каждого игрока
  });
}

function displaySticker(player, containerId) {
  const stickerId = player.equippedSticker;
  if (stickerId) {
    // Получаем информацию о стикере из таблицы стикеров
    const sticker = getStickerById(stickerId, player);
    if (sticker) {
      // Создаем элемент изображения для стикера
      const stickerImage = document.createElement('img');
      stickerImage.src = sticker.imageUrl;
      stickerImage.alt = sticker.name;
      stickerImage.classList.add('sticker'); // Добавляем класс для стилизации стикера

      // Добавляем стикер на страницу
      const stickerContainer = document.getElementById(containerId);
      if (stickerContainer) {
        stickerContainer.innerHTML = ''; // Очищаем контейнер перед добавлением нового стикера
        stickerContainer.appendChild(stickerImage);
      }
    }
  }
}

function getStickerById(stickerId, player) {
  // Здесь должен быть код для получения информации о стикере из таблицы стикеров
  // Например, можно использовать AJAX запрос к серверу
  // или просто получить данные из локального массива стикеров
  // В данном примере я просто возвращаю заглушку
  if (stickerId === 'diamond') {
    // Проверяем, доступен ли стикер Diamond для игрока
    if (isStickerAvailable(stickerId, player)) {
      return {
        id: 'diamond',
        name: 'Diamond Sticker',
        imageUrl: '/img/diamond_sticker.png' // Замените на реальный URL
      };
    } else {
      return null; // Стикер недоступен для игрока
    }
  }
  return null;
}

function isStickerAvailable(stickerId, player) {
  // Здесь должен быть код для проверки доступности стикера для игрока
  // Например, можно проверить, есть ли стикер в списке доступных стикеров
  // или проверить, выполнил ли игрок определенное условие для получения стикера
  if (player.availableStickers && player.availableStickers.includes(stickerId)) {
    return true;
  }
  return false;
}
