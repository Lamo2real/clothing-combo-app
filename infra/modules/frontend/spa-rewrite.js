// App routes have no file extension: serve index.html for them. Attached to the default behaviour only, so /v1/* and
// /img/* keep their own answers.
function handler(event) {
  var request = event.request;
  var last = request.uri.substring(request.uri.lastIndexOf("/") + 1);
  if (last.indexOf(".") === -1) {
    request.uri = "/index.html";
  }
  return request;
}
