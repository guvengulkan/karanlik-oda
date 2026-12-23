# Karanlık Oda

Tarayıcıda çalışan, WebGL 2 tabanlı fotoğraf düzenleyici. Fotoğraflar sunucuya gönderilmez; işleme ve saklama ziyaretçinin kendi tarayıcısında olur.

Site: https://guvengulkan.github.io/karanlik-oda/

## Özellikler

- RAW işleme (LibRaw), 16 bit doğrusal, Rec. 2020 çalışma alanı
- TIFF içe aktarma: 8, 16 ve 32 bit; RGB ve gri; sıkıştırmasız, LZW, ZIP ve PackBits; gömülü ICC profili
- Işık, renk, eğri, renk karıştırıcı, renk derecelendirme, efekt, detay ve optik ayarları
- Fırça, doğrusal ve radyal maske; iyileştirme ve klonlama; kırpma ve perspektif
- JPEG, PNG, WebP ve 16 bit TIFF dışa aktarma; sRGB, Display P3, Adobe RGB, ProPhoto RGB
- Vizör arayüzü: tam ekran fotoğraf, her sekmede ayar kadranı, telefon düzeni, bütün ayarları açan panel ve ışık kaybını ölçüp öneri sunan yardımcı Obi

## Yerelde çalıştırma

Derleme adımı yok. Modüller ve Worker için bir HTTP sunucusu gerekir:

    python3 -m http.server 8000

## Dosyalar

- `js/app.js`: arayüz ve komutlar
- `js/dial.js`: ayar kadranı
- `js/obi.js`: Obi'nin çizimi ve ışık ölçümü
- `js/gl.js`: WebGL işleme hattı
- `js/model.js`: düzenleme verisi, geometri, eğriler, hazır görünümler
- `js/raw.js`: RAW çözme ve başlangıç pozlaması
- `js/tiff.js`: TIFF okuyucu (Worker)
- `js/color.js`: renk alanı matrisleri ve ICC profilleri
- `js/io.js`: içe ve dışa aktarma, EXIF, TIFF, tarayıcı deposu

## Üçüncü taraf

RAW çözücü LibRaw'dır (LGPL 2.1 veya CDDL 1.0). Ayrıntı: `vendor/libraw/NOTICE.txt`.
