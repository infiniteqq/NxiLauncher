// The desktop pop-up stack. The main process calls addNotice(), which resolves once the card is gone.
function addNotice(item) {
  return new Promise(resolve => {
    const card = noticeCard(item);
    el('stack').append(card);
    if (item.sound) chime(item.kind);
    setTimeout(() => {
      card.classList.add('leaving');
      setTimeout(() => { card.remove(); resolve(true); }, 300);
    }, NOTICE_MS);
  });
}
