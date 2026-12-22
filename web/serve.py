"""Serve only Cinder Sky's redistributable browser files on loopback."""
from argparse import ArgumentParser
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
import webbrowser

# Concurrent ES module and GLB requests can exceed the default TCP backlog.
class PreviewServer(ThreadingHTTPServer):
    request_queue_size=64

class Assets(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.glb':'model/gltf-binary', '.js':'text/javascript'}
    def end_headers(self):
        self.send_header('Cache-Control','no-cache')
        self.send_header('X-Content-Type-Options','nosniff')
        super().end_headers()

if __name__=='__main__':
    arg=ArgumentParser()
    arg.add_argument('--port',type=int,default=0)
    arg.add_argument('--open',action='store_true')
    arg.add_argument('--compare',action='store_true',help='Open the replay studio')
    opts=arg.parse_args()
    root=Path(__file__).resolve().parent/'public'
    with PreviewServer(('127.0.0.1',opts.port),partial(Assets,directory=str(root))) as server:
        address=f'http://127.0.0.1:{server.server_port}/'
        if opts.compare:address+='?studio&replay=R08'
        print('Cinder Sky  · ',address,'   (Ctrl+C to stop)',flush=True)
        if opts.open: webbrowser.open(address)
        try: server.serve_forever()
        except KeyboardInterrupt: pass
