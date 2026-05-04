function displaySticker(player) {
  const stickerId = player.equippedSticker;
  if (stickerId) {
    // Получаем информацию о стикере из таблицы стикеров
    const sticker = getStickerById(stickerId, player);
    if (sticker) {
      // Создаем элемент изображения для стикера
      const stickerImage = document.createElement('img');
      stickerImage.src = sticker.imageUrl;
      stickerImage.alt = sticker.name;
      // Добавляем стикер на страницу
      document.getElementById('sticker-container').appendChild(stickerImage);
    }
  }
}

function getStickerById(stickerId, player) {
  // Здесь должен быть код для получения информации о стикере из таблицы стикеров
  // Например, можно использовать AJAX запрос к серверу
  // или просто получить данные из локального массива стикеров
  // В данном примере я просто возвращаю заглушку
  if (stickerId === 'diamond') {
    // Проверяем, есть ли стикер Diamond в списке доступных стикеров для игрока
    if (player.availableStickers && player.availableStickers.includes('diamond')) {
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
