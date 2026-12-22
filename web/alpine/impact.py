"""Render the arcade round's original sound with the game's stereo cue tools."""
import sys
from pathlib import Path
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from boom import Cue, ramp, tone

cue = Cue(2.2, 57481)
t = cue.t
cue.add(ramp(t/.002) * (cue.air(250, 4400) * .58 * np.exp(-t/.055)
        + tone(38 + 84*np.exp(-t/.045)) * np.exp(-t/.33)))
for side in (-1, 1):
    u = np.maximum(t - .019 - side*.006, 0)
    texture = 1 + .33*cue.air(3, 22)
    body = .73*cue.air(45, 179) + .38*cue.air(180, 650) + .24*cue.air(651, 1800)*np.exp(-3*u)
    cue.add(body*ramp(u/.036)*np.exp(-u/.39)*texture, .79*side)
    for delay in cue.rng.uniform(.08, .58, 6):
        v = np.maximum(u - delay, 0)
        cue.add(cue.air(1250, 5500)*ramp(v/.001)*np.exp(-v/.014)*.092, .83*side)
cue.save('impact', 1.29)
