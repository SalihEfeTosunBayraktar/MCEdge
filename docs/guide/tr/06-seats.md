# Oturulabilir bloklar

Sandalyeler, banklar ve koltuklar: oyuncular bloğa sağ tıklayıp oturur. Prosedür ya da kod gerekmez.

## 1. Açın

Bloğu açın ve **Oturma** sayfasına gidin. **Oturulabilir** kutusunu işaretleyin. Sağdaki önizleme, oyunun oturttuğu gibi her koltukta oturan bir oyuncuyla bloğu gösterir.

## 2. Koltukları yerleştirin

| Ne | Nasıl |
| --- | --- |
| Koltuk ekleme | Önizlemede bloğun üstüne tıklayın. |
| Koltuk taşıma | İşaretçisini (beyaz daire) sürükleyin. Tam piksellerle kayar; serbestçe taşımak için **Hizala**'yı kapatın ya da Shift'e basın. |
| Koltuk döndürme | Okun ucunu sürükleyin ya da koltuğu seçip R'ye basın (Shift+R geri çevirir). Bloğun altındaki gri ok önünü gösterir. |
| Koltuk silme | Seçin ve Delete'e basın. |
| Birkaç koltuk | Önizlemenin altına sayıyı yazıp **Dağıt**'a basın: koltuklar bloğun uzun kenarı boyunca eşit dağılır. |
| Uzanma | Koltuğun **Duruş** değerini **Uzan** yapın: oyuncu sırtüstü uzanır, başı okun yönünde, gövdenin ortası noktanın üstünde olur. Kanepenin uzun kenarı için uygundur. Yatak yoktur: kimse uyumaz ve gece geçmez. Uzanan oyuncu bir gövde boyu yer kaplar; bu yüzden altındaki koltuklar o kalkana kadar boş kalır ve birinin oturduğu yerde uzanma noktası verilmez. L biçimli bir kanepenin her koluna ayrı bir uzanma noktası koyun. |

Formdaki **Koltuklar** satırları aynı değerleri tutar (piksel, 16 = bir blok; yön, önden derece olarak) ve elle yazılabilir.

## 3. Oturma yüksekliği

**Otomatik** her koltuğu altındaki blok kutularının üstüne koyar (Sınır kutuları sayfası): 8 piksel yüksekliğinde bir kutu 0,5 blokluk oturma yüksekliği verir; önizlemedeki yeşil çizgiler bu kutulardır. **Elle** her koltuğun kendi yüksekliğini kullanır.

## 4. Kurallar

- **Yalnız eli boşken**: elinde bir şey tutan oyuncu oturmak yerine o şeyi her zamanki gibi bloğa kullanır.
- **Kalkınca durduğu yer**: bloğun üstünde, koltuğun önünde ya da oyuncunun oturmadan önce durduğu yerde.
- Sinsi yürümek oyuncuyu kaldırır. Bloğu kırmak ya da değiştirmek herkesi kaldırır. Dolu koltuk oturmayı reddeder.
- Yerleştirilirken oyuncuya dönen bir blok, koltuklarını da onunla birlikte döndürür.

## 5. Tek bloktan büyük mobilyalar

Kanepeler ve uzun sandalyeler birkaç bloğa yayılır. **Sınır kutuları** sayfasında **Birden çok bloğa yayılır** kutusunu işaretleyin ve kutuları parçanın tamamına çizin: kutular 0'ın altına ve 16'nın üstüne çıkabilir (16 = bir blok; iki blok geniş, üç blok derin bir kanepe x -16 ile 16, z -16 ile 32 arasındadır). Kutuların dokunduğu her blok parçanın bir kısmı olur; önizleme bunları mavi çerçeveyle gösterir.

- Koymak için bu blokların hepsinin boş olması gerekir; tek bloklu bir parça gibi oyuncuya dönük durur.
- Herhangi bir parçayı kırmak tamamını kırar ve bir kez düşer. Pistonlar onu itemez.
- Koltuklar aynı pikselleri kullanır; bir kanepenin koltukları bloklarından herhangi birinde olabilir, herhangi bir parçaya tıklamak en yakın boş koltuğa oturtur.

## 6. Prosedürlerden

**Varlıklar** kategorisinde **... varlığını x y z konumundaki bloğa oturt** (herhangi bir blok: oturulabilir bir bloğun boş koltuğu, diğer bloklarda üst yüzü), **... oturuyor** ve **... varlığını kaldır** blokları vardır.

## 7. Derleyin ve çalıştırın

Derleyip çalıştırın: bloğa boş elle sağ tıklayın. Her motor aynı ortak koltuk kodunu kullanır ve koltukları modun verisinden okur; bu yüzden daha fazla oturulabilir blok eklemek kod eklemez.
