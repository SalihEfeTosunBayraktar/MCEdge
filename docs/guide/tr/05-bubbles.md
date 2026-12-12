# Baloncuk ekleyin

Baloncuk, oyuncunun kafasının üstünde görünen bir konuşma baloncuğudur: arka plan, ikon, kısa bir yazı ve gösterme ile gizleme animasyonlarından oluşur. Küçük bir overlay gibi tasarlarsınız ve bir prosedürden gösterirsiniz.

## 1. Baloncuğu oluşturun

**Yeni öğe > Baloncuk**'u seçin ve bir kimlik verin (`trade_offer`). Sağdaki tuval baloncuğu oyunda göründüğü gibi bir oyuncunun kafasının üstünde çizer ve formu değiştirdikçe güncellenir.

## 2. Tasarlayın

| Bölüm | Alanlar |
| --- | --- |
| Arka plan | Hazır konuşma baloncuğu için boş bırakın ya da projedeki herhangi bir PNG seçin: gerilir veya **9 dilim** olur; böylece baloncuk genişlediğinde köşeler boyutunu korur. |
| İkon | Projedeki herhangi bir PNG ve boyutu. Varsayılan olarak kuyruğun üstünde ortalanır; serbestçe yerleştirmek için tuvalde sürükleyin. |
| Yazı | Baloncuğun üstündeki yazı, rengi, gölgesi ve boyutu. Prosedürün yazısının geleceği yere `{text}` yazın (`Takas: {text}`). |
| Yerleşim | Piksel olarak genişlik ve yükseklik (32 piksel 0,6 bloktur), dünyadaki boyut, kafanın üstündeki ek yükseklik. |
| Davranış | **Belirme** ve **kaybolma** biçimi (solma, büyüme veya küçülme, yukarı ya da aşağı kayma; her birinin tik cinsinden süresi ve eğrisi vardır), tik cinsinden **aktif süre** (0: temizlenene kadar), bir ses. |

Yanında `.png.mcmeta` dosyası olan, kare kare dizilmiş bir resim şeridi hem tuvalde hem oyunda animasyon olarak oynar; oynatma modunu doku düzenleyicisinde seçersiniz (döngü, bir kez oynayıp durma, ileri-geri). **İsim etiketi görünsün** seçeneği, isim etiketi görünürken baloncuğu oyunun yaptığı gibi yukarı kaydırır.

### Zaman çizelgesi

Tuvalin altındaki zaman çizelgesi baloncuğun ömrünün üç parçasını gösterir: **Belirme**, **Bekleme** ve **Kaybolma**. **Oynat** bir kez çalıştırır (**Döngü** tekrarlar), kaydırıcı istediğiniz tike götürür ve tuval baloncuğu o anda oyunun çizdiği gibi gösterir. Aktif süre, baloncuğun gösterildiği andan kaybolmaya başlayana kadar ekranda kalma süresidir (belirme süresi buna dahildir); 0 ("temizlenene kadar") iken bekleme parçası yalnızca kısa bir örnektir. Eski tek animasyonla kaydedilmiş baloncuklar, belirme ve kaybolma için aynı görünümle açılır.

## 3. Prosedürden gösterin

Bir prosedürde **Baloncuklar** kategorisinde **... üstünde ... baloncuğunu ... yazısıyla ... tik göster** bloğu vardır: baloncuğu, oyuncuyu, bir yazıyı (`{text}` yerine geçer) ve bir süreyi seçersiniz (-1: baloncuğun kendi süresi, 0: temizlenene kadar). **... üstündeki baloncuğu kaldır** baloncuğu kaldırır; baloncuk bir anda yok olmak yerine kaybolma geçişini oynar. Süre bu tek baloncuk için aktif süreyi belirler; -1 verilirse baloncuğun kendi aktif süresi kullanılır.

## 4. Derleyin ve çalıştırın

İstemciyi derleyip çalıştırın: baloncuk, aynı boyuttaki her oyuncu için oyuncunun kafasının üstünde görünür ve her motorda çalışır. Başka bir şey gerekmez: derleme her baloncuğu veriye çevirir ve hepsini tek bir çizici çizer.

Eski ikon blokları (**... üstünde ... baloncuğunu göster**) çalışmaya devam eder; `textures/bubbles/` içindeki bir ikonla hazır baloncuğu gösterirler. Kimliği `default` olan bir baloncuk öğesi bu hazır baloncuğun yerini alır.
