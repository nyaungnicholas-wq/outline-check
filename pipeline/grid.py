"""The 0.5 m working grid, in the checker's own metres from the south-west corner of the sample."""
import numpy as np

from check import BOX, H, KX, KY, W

CELL = 0.5
# US survey data (the laser scan and NAIP photos) uses NAD83. The outlines use WGS84.
# Here the same spot reads 1.29 m further east and 0.39 m further south in NAD83
# (NAD83(2011) minus ITRF2014, epoch 2010, checked with PROJ and against the roofs).
DATUM = (1.29, -0.39)
PAD = 40  # metres kept around the sample so the 30 m fire zones are complete
SHAPE = (int((H + 2 * PAD) / CELL), int((W + 2 * PAD) / CELL))  # rows go north


def rc(x, y):
    """Metres to fractional row and column."""
    return (np.asarray(y) + PAD) / CELL, (np.asarray(x) + PAD) / CELL


def lonlat():
    y = (np.arange(SHAPE[0]) + .5) * CELL - PAD
    x = (np.arange(SHAPE[1]) + .5) * CELL - PAD
    x, y = np.meshgrid(x, y)
    return BOX[0] + x / KX, BOX[1] + y / KY
