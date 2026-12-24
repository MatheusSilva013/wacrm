// Cole em script.google.com (na conta da agenda) e publique como App da Web:
// "Executar como: Eu" e "Quem pode acessar: Qualquer pessoa".
// O link gerado permite criar eventos na sua agenda: trate como uma senha.
function doPost(e) {
  const v = JSON.parse(e.postData.contents)
  CalendarApp.getDefaultCalendar().createEvent(v.title, new Date(v.start), new Date(v.end), {
    location: v.location,
    description: v.details,
  })
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(
    ContentService.MimeType.JSON,
  )
}
