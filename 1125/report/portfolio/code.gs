function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('Portfolio | Personal Website')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
