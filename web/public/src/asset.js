// public.py embeds the URL table here. Local development uses relative paths,
// and portable.py replaces this module with its in-memory resolver.
const urls = null
export function asset(path){
  if(!urls)return path
  if(!urls[path])throw Error('Unbundled asset: '+path)
  return urls[path]
}
