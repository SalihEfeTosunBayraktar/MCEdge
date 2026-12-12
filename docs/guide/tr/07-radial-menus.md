# Radyal menüler ve çalışma zamanı resimleri

Radyal menü, bir tuşla açılan dilimli bir çarktır: oyuncu fareyi bir dilime doğru götürüp bırakır (ya da tıklar). Emote'lar, hızlı komutlar, arayüzlere kısayollar ve başka her şey için kullanılabilir; içindeki hiçbir şey tek bir kullanıma bağlı değildir.

## 1. Bir tane yapın

**Yeni öğe > Radyal menü**. Sağdaki önizleme çarkı oyundaki gibi çizer; fareyi üstünde gezdirince farenin altındaki dilimi, adı ve açıklamasıyla birlikte ortada görürsünüz.

| Grup | Ne ayarlar |
| --- | --- |
| Açılış | Varsayılan tuş (oyuncular değiştirebilir; **Yok** menüyü yalnızca prosedürlerden açar), **Basılı tut** (tuşu bırakmak seçer) ya da **Aç/kapa** (basınca açılır, tıklayınca seçilir), kontroller menüsündeki ad. |
| Çark | Boyut, boşluk, dilimler arası ayırıcı, dilim renkleri (normal, farenin altında, devre dışı) ve opaklık ya da her dilimin ikonunun altına çizilen resimler. |
| Arka plan | Çarkın arkasında isteğe bağlı bir resim; gerilir ya da 9 dilim olur, payı ayarlanır. |
| Orta | Başlık, farenin altındaki dilimin adı ve açıklamasının görünüp görünmeyeceği, ortada bir ikon, yazı rengi, açılış biçimi (solma, büyüme, yukarı ya da aşağı kayma; süresi ve eğrisi ile: baloncuklarla aynı zamanlama modeli). |
| Sekmeler | En fazla 9 sekme; fare tekerleği (yukarı: sonraki sekme, aşağı: önceki), çarkın üstündeki oklar ya da sayı tuşları sekmeleri değiştirir. |

## 2. Dilimler

**Burada listelenenler** türündeki bir sekme en fazla 12 dilim tutar. Dilimin bir kimliği, adı, açıklaması, ikonu (bir doku ya da bir eşya) ve bir eylemi vardır:

| Eylem | Ne yapar |
| --- | --- |
| Komut | Komutu oyuncu olarak, oyuncunun kendi yetkileriyle çalıştırır (`/say hi`, `/trade`). |
| Prosedür | Bir prosedürü `menu`, `tab` ve `slice` bağımlılıklarıyla çalıştırır. |
| Başka bir radyal menü aç | Onun yerine o menüyü açar. |
| Arayüz aç | Oyuncunun bulunduğu konumda bir arayüz açar. |
| Baloncuk göster | Oyuncunun kafasının üstünde, bir yazıyla bir baloncuk öğesi gösterir. |
| Çalışma zamanı resmini baloncukta göster | Bir çalışma zamanı resim klasöründeki (aşağıda) bir resmi oyuncunun kafasının üstünde gösterir. |

Bir dilimin **koşulu** olabilir (doğru ya da yanlış döndüren bir prosedür); menü her açıldığında sunucuda sınanır: yanlış olduğu sürece dilim gizlenir ya da gri gösterilir ve seçmek hiçbir şey yapmaz.

## 3. Çalışma zamanı resimleri

**Çalışma zamanı klasöründeki resimler** türündeki bir sekmenin sabit dilimleri yoktur: sunucudaki `config/<modid>/<klasör>/` içindeki her PNG ya da GIF için bir dilim gösterir, her seferinde bir sayfa; dosya adı (`a-z` harfleri, rakamlar, `_`) dilimin kimliği ve adı olur. Sunucu sahipleri modu yeniden derlemeden resim ekler; `/<modid> reload` (operatörler) klasörleri yeniden okur ve resimleri herkese gönderir. GIF'ler animasyon olarak oynar. Sınırlar: her biri 1 MB olan 64 dosya, kenar başına 1024 piksel, 32 GIF karesi. Sekmenin eylemi seçilen dosyayla çalışır: onu baloncuk olarak gösterir (yazıdaki `{id}` dosya adıdır), bir komut ya da prosedür çalıştırır.

Çalışma zamanı resimleri yalnızca menüler için değildir: **Baloncuklar** kategorisindeki **çalışma zamanı resmini baloncukta göster** bloğu `klasör/ad` resmini herhangi bir oyuncunun üstünde gösterir.

## 4. Prosedürlerden

**Arayüz ve istemci** kategorisinde bir oyuncu için **radyal menüyü aç**, **radyal menüyü kapat** ve **radyal menünün dilimini ... yap** (gösterilir, gizlenir, devre dışı olur ya da koşuluna döner) blokları vardır. **Radyal menü dilimi seçildiğinde** genel tetikleyicisi, herhangi bir dilimin eyleminden sonra `menu`, `tab` ve `slice` ile çalışır.

## 5. Derleyin ve çalıştırın

Derleyip çalıştırın, sonra tuşa basın. Her menü modun içinde veri olarak durur (`radial_menus.json`) ve tek bir ortak ekran onu okur; bu yüzden menü eklemek kod eklemez.
