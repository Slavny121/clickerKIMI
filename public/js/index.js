function displaySticker(player) {
  const stickerId = player.equippedSticker;
  if (stickerId) {
    // Получаем информацию о стикере из таблицы стикеров
    const sticker = getStickerById(stickerId);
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

function getStickerById(stickerId) {
  // Здесь должен быть код для получения информации о стикере из таблицы стикеров
  // Например, можно использовать AJAX запрос к серверу
  // или просто получить данные из локального массива стикеров
  // В данном примере я просто возвращаю заглушку
  if (stickerId === 'diamond') {
    return {
      id: 'diamond',
      name: 'Diamond Sticker',
      imageUrl: '/img/diamond_sticker.png' // Замените на реальный URL
    };
  }
  return null;
}
