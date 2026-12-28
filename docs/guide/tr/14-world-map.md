# Dünya haritası: mini harita, büyük harita ve yol noktaları

Bir mod kendi haritasını getirebilir: ekranda bir mini harita ve bir tuşla açılan büyük bir harita. Harita oyuncu gezdikçe dolar, görülen yerleri saklar ve yol noktalarını gösterir: oyuncunun işaretlediği yerler ve prosedürlerinin verdiği yerler. Kod ya da doku gerekmez.

## 1. Bir tane yap

**Yeni öğe > Dünya haritası**. Projede bir tane olur. Sağdaki önizleme, uydurma bir arazi üzerinde mini haritayı ekrandaki yerinde ve büyük haritayı gösterir.

| Grup | Ne ayarlar |
| --- | --- |
| Mini harita | Olup olmadığı, ekrandaki yeri, boyutu, başlangıç yakınlığı, çerçeve rengi ve altındaki oyuncu koordinatları. |
| Açılış | Büyük haritanın tuşu, mini haritayı gösterip gizleyen tuş (oyuncular ikisini de değiştirebilir) ve bir **gösterme koşulu**: o prosedür yanlış döndürdükçe mini harita görünmez ve tuş bir şey yapmaz. Oyuncunun önce bir pusula ya da yetenek bulması gerekiyorsa kullan. Gezilen yerler yine kaydedilir. |
| Keşif | Oyuncunun çevresinde kaç chunk'ın doldurulduğu. |
| Yol noktaları | Oyuncuların kendi noktalarını ekleyip ekleyemeyeceği ve son ölümün işaretlenip işaretlenmeyeceği. |

## 2. Harita ne gösterir

Açık gökyüzü altında harita arazinin yukarıdan görünüşüdür: yükselen yamaçlar açık, alçalanlar koyu, su derinleştikçe koyulaşır. Nether gibi tavanı olan bir boyutta oyuncunun çevresindeki katmandır: altındaki zemin, kaya ise koyu duvar; oyuncu yükselip alçaldıkça katman değişir. Buna boyutun kendi ayarlarıyla karar verilir, bu yüzden kendi boyutlarında da çalışır. End'de boşluk boş kalır.

Gezilen arazi oyuncunun bilgisayarında, dünya ve boyut başına saklanır.

## 3. Büyük haritada

- Kaydırmak için sürükle, farenin çevresinde yakınlaştırmak için tekerleği kullan.
- Yol noktası eklemek için boş bir yere sağ tıkla: ad, renk ve simge. Değiştirmek ya da silmek için kendi noktana sağ tıkla.
- Sağdaki listede bütün yol noktaları vardır. Tıklayınca oraya gider, satır sonundaki kutu noktayı gizler ya da gösterir.
- Listenin altındaki düğmeler oyuncuya döner, mini haritayı açıp kapatır ve yakınlığını değiştirir.

## 4. Prosedürlerden

**Harita** kategorisi:

| Blok | Ne yapar |
| --- | --- |
| Yol noktası ver | Bir oyuncunun haritasında bir yeri işaretler. Aynı kimlik yeniden verilirse yeri ya da adı değişir. |
| Herkese yol noktası ver | Aynısını, sonradan katılanlar dahil, bütün oyuncular için yapar. |
| Yol noktasını kaldır, herkesin yol noktasını kaldır | Geri alır. |
| Yol noktasını göster | Bir oyuncu için gösterir ya da gizler. |
| Yol noktası var | Oyuncuda bu nokta varken doğrudur. |
| Haritayı aç | Bir oyuncunun büyük haritasını açar. |

**Haritada yol noktasına tıklandığında** genel tetikleyicisi, oyuncu bulunduğu boyuttaki bir yol noktasına tıklayınca sunucuda çalışır; `entity`, `waypoint` (kimliği) ve `x`, `y`, `z` verir. Bir görev başlatmak, bildirim göstermek ya da modun istiyorsa oraya ışınlamak için kullan.

Yol noktaları dünyayla kaydedilir. Sınırlar: bir oyuncunun eklediği 64, prosedürlerin bir oyuncuya verdiği 64, herkese verilen 128.
