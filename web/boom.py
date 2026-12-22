"""Generate the original stereo acceleration cue with NumPy and FFmpeg."""
import numpy as np
from pathlib import Path
import subprocess

SR=48000

def tone(freq):
    return np.sin(np.cumsum(freq)*(2*np.pi/SR))

def ramp(x):
    return np.sin(np.pi/2*np.clip(x,0,1))**2

class Cue:
    def __init__(self,duration,seed):
        self.rng=np.random.default_rng(seed)
        self.t=np.arange(round(duration*SR))/SR
        self.mix=np.zeros((len(self.t),2))
        self.freq=np.fft.rfftfreq(len(self.t),1/SR)

    def air(self,lo,hi):
        signal=self.rng.standard_normal(len(self.t))
        filt=ramp((self.freq-lo*.7)/(.45*lo))*ramp((1.17*hi-self.freq)/(.34*hi))
        band=np.fft.irfft(np.fft.rfft(signal)*filt)
        return band/band.std()

    def add(self,x,pan=0):
        self.mix+=x[:,None]*np.sqrt([1-pan,1+pan])

    def save(self,name,drive):
        out=Path(__file__).resolve().parent/'public'/'audio'/(name+'.m4a')
        wave=np.tanh(self.mix*drive)*ramp((self.t[-1]-self.t)/.12)[:,None]
        wave*=.72/np.abs(wave).max()
        subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(SR),'-ac','2',
            '-i','pipe:0','-c:a','aac','-b:a','192k','-movflags','+faststart',str(out)],
            input=wave.astype('<f4').tobytes(),check=True)


def render():
    cue = Cue(1.98, 4319)
    # Two close, dry transients. Keep the low thump centred, with diffuse
    # air and a longer, wider rumble that falls away behind the listener.
    for delay, gain, pan in [(.006, 1.0, -.14), (.106, .73, .15)]:
        t = np.maximum(cue.t-delay, 0.)
        crack = .43*cue.air(310, 3700)*np.exp(-t/.016)
        crack += .22*cue.air(2200, 9700)*np.exp(-t/.006)
        chest = .75*cue.air(72, 265)*np.exp(-t/.085)
        bass = tone(43+94*np.exp(-t/.021))*np.exp(-t/.174)
        cue.add((crack+chest+bass*1.13)*gain*ramp(t/.0016),pan)
    for side in (-1,1):
        t = np.maximum(cue.t-.012*(2+side), 0.)
        swell = ramp(t/.067)*np.exp(-t/.406)
        tail = cue.air(40,102)*.47+cue.air(95,254)*.24
        wash = cue.air(221,840)*.16+cue.air(950,3450)*.046
        cue.add((tail+wash*np.exp(-t/.26))*swell*(.82+.11*cue.air(3,14)),side*.79)
    cue.save('boom',1.09)

if __name__=='__main__':
    render()
