# Ekranlar: arayüz editörü

Arayüz, görsel olarak yerleştirdiğiniz bir ekrandır: bir tuval üzerinde etiketler, düğmeler, görseller, metin alanları ve eşya yuvaları. Yalın bir ekran ya da yuvaları ve oyuncu envanteri olan bir kutu olabilir; bir bloktan, eşyadan ya da prosedürden açılır.

## 1. Bir tane yapın

**Yeni öğe > Arayüz**. Sayfada iki sekme vardır: **Düzenleyici** ve **Ekran ve tetikleyiciler**. **Ekran** grubunda **Ekran türü**'nü seçin: **Yuvasız** ya da **Yuvalı** (oyuncu envanterini ekleyen bir kutu); piksel olarak **Genişlik** ve **Yükseklik**, **Arka planı çiz** (bileşenlerin arkasındaki varsayılan panel), **Her uzaklıkta açık kal** ve **Oyunu duraklat** da burada. Tuvalin köşesini sürükleyerek de boyutlandırabilirsiniz.

## 2. Bileşenler

**Bileşen ekle** (tuvalin sol altında) şunlardan birini ekler: **Etiket**, **Düğme**, **Dokulu düğme**, **Görünmez düğme**, **Açma kapama düğmesi**, **Metin alanı**, **Onay kutusu**, **Görsel**, **Durumlu görsel**, **Çubuk** ve **Yuva**. Bir bileşeni sürükleyerek taşıyın; birkaçını seçmek için Shift+tık ya da Ctrl+tık, kaydırmak için ok tuşları, kaldırmak için **Delete** kullanın. **Çoğalt**, **Kopyala** ve **Yapıştır** sağ tık menüsündedir. Yan paneldeki **Bileşen** sekmesi seçili bileşenin alanlarını tutar (**Tüm özellikler** ya da **Yalnız ana özellikler**); birkaçı seçiliyken bir alan hepsini değiştirir.

| Bileşen | Ana alanlar |
| --- | --- |
| Etiket | **Metin** (ya da bir **Metin prosedürü**), **Renk**, **Yazı boyutu**, **Hizalama**, **Arka plan**. |
| Düğme, Dokulu düğme, Açma kapama düğmesi | **Metin** ya da dokular (**Normal doku**, **Üzerine gelince doku**; açma kapama düğmesinde ayrıca kapalı ve açık dokular) ve **Tıklanınca**: sunucuda çalışan prosedür. Açma kapama düğmesinin **Açık olduğu durum** prosedürü düğmenin ne zaman açık görüneceğini söyler. |
| Görsel, Durumlu görsel | Bir proje PNG'si; durumlu görsel, bir prosedüre ya da her durumun koşuluna göre resimler arasında geçer (örneğin çizilmiş adımlardan oluşan bir gösterge). Animasyonlu dokular oynar. |
| Çubuk | Can, enerji ya da ilerlemeyi dolu kısım olarak gösterir: **Değer prosedürü** ve **En yüksek değer prosedürü** (ya da sabit **Değer** ve **En yüksek değer**), **Dolma yönü**, **Dolgu rengi** ya da **Dolgu dokusu**, arkasındaki **Boş kısım rengi** ve yeni değere kayarak ulaşması için **Yumuşak geçiş**. |
| Yuva | Aşağıya bakın. |

Bir bileşenin **Adı** ve, uygun olduğunda, bir **Görünme koşulu** (istemcide çalışan mantık prosedürü) ile bir **Z sırası** (etiket, görsel ve çubuklarda) olabilir. Resim çizen bileşenlerde **Opaklık** ve **Renk filtresi** vardır.

### Katmanlar ve gruplar

Yandaki **Katmanlar ve bileşenler** listesi bileşenleri **Katmanlar**'da tutar (**Katman ekle**). Bir katman düzenleyicide gizlenebilir ya da kilitlenebilir, yukarı ya da aşağı alınabilir: üstteki katmanlar sonra çizilir. Bileşenleri seçip **Grupla** ile tek parça taşıyın; **Izgara yap** bir bileşeni satır x sütun ızgarasına çevirir (yuva ızgarası ardışık numara alır). **Hizala** düğmeleri bileşenleri ilk seçilene ya da ekranın kenarlarına dizer; **Izgaraya hizala** Düzenleyici sayfasındaki **Izgara** grubunun ızgarasını kullanır.

## 3. Yuvalar

Yuva, eşyalar için 18 x 18'lik bir çerçevedir; ekranın **Yuvalı** olması gerekir. Alanlar: **Yuva sırası** (envanterdeki yeri), **Yalnız çıktı**, **Yalnız bu eşya**, **İzinli eşyalar** (eşyalar ve `#etiketler`), **Kilitli** ve **Kilit koşulu** (mantık prosedürü) ve **Kapanınca iade etme**.

**Yuva envanteri** eşyaların nerede durduğunu belirler: **Blok** (arayüzün açıldığı blok, eşya ya da geçici bir envanter) ya da **Ortak oturum**: aynı oturum adını açan oyuncular yuvaları paylaşır; **Oturum yuvaları** kaç tane olduğunu belirler.

## 4. Açın

- Bir **blok**: **Envanteri var**'ı işaretleyin ve **Arayüz**'ü seçin.
- Bir **eşya**: **Bağlı arayüz**'ünü seçin ve **Sağ tıkta arayüzü aç**'ı işaretleyin.
- Bir **prosedür**: **... için ... arayüzünü aç** bloğu (ayrıca **... bloğundan aç** ve **... oturumunda aç**) ve **... için açık ekranı kapat**.

**Ekran ve tetikleyiciler** sayfası **Açıldığında**, **Açıkken (her tik)**, **Kapandığında** ve **Bir yuva değiştiğinde** çalışan prosedürleri tutar; hepsi sunucuda çalışır.

## 5. Katmanlar (overlay)

**Katman** öğesi aynı editörü, oyunun üzerine çizilen bir yerleşim için (örneğin bir HUD) kullanır. **Oyunun arayüzü** eşya çubuğunu, canı ve gerisini bir kılavuz olarak çizer; böylece bileşenler onlardan uzak durur. **Ekran önizlemesi** katmanın farklı pencere boyutlarında ve arayüz ölçeklerinde nasıl göründüğünü gösterir.

## 6. Derleyin ve çalıştırın

Derleyip çalıştırın, sonra ekranı açın. Sorunlar paneli, tuhaf boyutta ya da arayüzden büyük çizilen görseller için uyarır.
