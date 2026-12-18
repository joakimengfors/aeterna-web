"""Write a layered PSD (pixel layers, 300 dpi) from a list of (name, RGBA image at full canvas size)."""
from psd_tools import PSDImage
from psd_tools.api.layers import PixelLayer
from psd_tools.constants import Resource
from psd_tools.psd.image_resources import ImageResource, ResoulutionInfo

def save_psd(path, size, layers, dpi=300):
    psd = PSDImage.new('RGB', size)
    info = ResoulutionInfo(horizontal=dpi * 65536, horizontal_unit=1, width_unit=2,
                           vertical=dpi * 65536, vertical_unit=1, height_unit=2)
    psd.image_resources[Resource.RESOLUTION_INFO] = ImageResource(key=Resource.RESOLUTION_INFO, data=info)
    for name, im in layers:
        im = im.convert('RGBA')
        bb = im.getbbox()
        if not bb: continue
        psd.append(PixelLayer.frompil(im.crop(bb), psd, name, bb[1], bb[0]))
    psd.save(path)
