mergeInto(LibraryManager.library, {
  // Hands one JSON message to the page, which passes it to the coach's screen.
  BmPost: function (text) {
    if (window.bmReceive) window.bmReceive(UTF8ToString(text));
  }
});
