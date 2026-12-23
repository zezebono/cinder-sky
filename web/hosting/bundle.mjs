// Build from public.py's allowlist. No disk resolution, npm imports or
// additional source files can enter the public module graph.
import {posix} from 'node:path'
import {text} from 'node:stream/consumers'
import {build} from 'esbuild'

const {aliases,sources}=JSON.parse(await text(process.stdin))
// The early menu and game share language, match and input state. Jolt and
// developer tools retain their existing lazy entry points next to launch.js.
const external=new Set(['src/i18n.js','src/match.js','src/controlSettings.js',
  'src/fall.js','src/studio.js'])
const graph={
  name:'hosted-game',
  setup(builder){
    builder.onResolve({filter:/.*/},({path,importer,kind})=>{
      const name=kind==='entry-point'?path:Object.hasOwn(aliases,path)?
        posix.normalize(aliases[path]):posix.join(posix.dirname(importer),path)
      if(!Object.hasOwn(sources,name))throw Error('Unknown hosted module '+name)
      if(external.has(name))return {path:'./'+posix.relative('src',name),external:true}
      return {path:name,namespace:'game'}
    })
    builder.onLoad({filter:/.*/,namespace:'game'},({path})=>({contents:sources[path]}))
  }
}
const result=await build({
  entryPoints:['src/main.js'],outfile:'src/launch.js',plugins:[graph],
  platform:'browser',format:'esm',target:'es2022',charset:'utf8',
  bundle:true,minify:true,write:false
})
process.stdout.write(result.outputFiles[0].contents)
