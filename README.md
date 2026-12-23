# Karanlık Oda

Tarayıcıda çalışan, WebGL 2 tabanlı fotoğraf düzenleyici. Fotoğraflar sunucuya gönderilmez; işleme ve saklama ziyaretçinin kendi tarayıcısında olur.

Site: https://guvengulkan.github.io/karanlik-oda/

## Özellikler

- RAW işleme (LibRaw), 16 bit doğrusal, Rec. 2020 çalışma alanı
- TIFF içe aktarma: 8, 16 ve 32 bit; RGB ve gri; sıkıştırmasız, LZW, ZIP ve PackBits; gömülü ICC profili
- Renk masası: Lift, Gamma, Gain ve Offset çarkları, Log çarkları, ton eğrisi, beş renk eğrisi, renk karıştırıcı
- Düğüm zinciri: sabit aşamalar ayrı ayrı kapatılabilir; sonuna kendi çarkı, eğrileri, maskesi ve gücü olan en çok 12 düzeltici eklenir, sıralanır, adlandırılır
- Ölçüm ekranları: RGB geçit, dalga, vektörskop ve histogram
- `.cube` LUT içe ve dışa aktarma, kare galerisi, referans kareye renk eşleme
- Tarayıcıda çalışan yapay zekâ: nesneye tıklayarak seçme, konu, gökyüzü, kişi, cilt, saç, giysi ve derinlik maskeleri; sahneye göre derecelendirme
- Otomatik rötuş: yüzdeki lekeleri ve düz alanlardaki toz lekelerini ölçümle bulup iyileştirir, cildi dokusunu koruyarak hafifçe dengeler; sonuç sıradan iyileştirme noktaları ve bir cilt maskesidir, tek güç ayarıyla değişir, geri alınır
- Işıklandır: fotoğrafın üstünde sürüklenen en çok dört sanal ışık; derinlik modelinden yüzey yönü ve gölge hesaplanır, ortam ışığı ayrıca kısılır, beş hazır kurulum vardır. Sonuç fiziksel ölçüm değil, tek kareden tahmindir
- Üç çalışma alanı: Basit (varsayılan; fotoğraf, sağda temel ayarlar), Renk masası, Vizör. Sahneyi derecelendir ve Otomatik rötuş her birinde üst çubukta, telefonda ilk sekmede
- Efekt, detay ve optik ayarları
- Fırça, doğrusal, radyal ve renk aralığı maskesi; iyileştirme ve klonlama; kırpma ve perspektif
- JPEG, PNG, WebP ve 16 bit TIFF dışa aktarma; sRGB, Display P3, Adobe RGB, ProPhoto RGB
- Vizör arayüzü: tam ekran fotoğraf, her sekmede ayar kadranı, telefon düzeni, ve ışık kaybını ölçüp öneri sunan yardımcı Obi

## Yerelde çalıştırma

Derleme adımı yok. Modüller ve Worker için bir HTTP sunucusu gerekir:

    python3 -m http.server 8000

## Dosyalar

- `js/app.js`: arayüz ve komutlar
- `js/suite.js`: renk masası, düğümler, kitaplık
- `js/scopes.js`: ölçüm ekranları
- `js/ai.js`, `js/ai-worker.js`: yapay zekâ maskeleri
- `js/retouch.js`: otomatik rötuş için leke ve toz ölçümü (model değil; cilt alanını kişi modeli verir)
- `js/relight.js`: yüzey yönleri ve hazır ışık kurulumları (ışığın kendisi `js/gl.js` içindeki `rl` geçişinde)
- `js/match.js`: renk eşleme
- `js/cube.js`: `.cube` okuma ve yazma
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

Yapay zekâ modelleri ve çalıştırıcıları: `vendor/ai/NOTICE.txt` (Apache 2.0 ve MIT).

Örnek fotoğraflar HDR+ Burst Photography Dataset setindendir (CC BY-SA 4.0): `ornek/NOTICE.txt`.
