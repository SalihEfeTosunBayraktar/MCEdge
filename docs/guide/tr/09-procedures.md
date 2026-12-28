# Prosedürler: blok editörü

Prosedür, Java yazmak yerine birbirine geçirdiğiniz bloklardan oluşan bir programdır. Oyunda bir şey olunca (bir tetikleyici) ya da bir öğe veya başka bir prosedür onu çağırınca çalışır. MCEdge onu her motor için Java'ya çevirir.

## 1. Bir tane yapın

**Yeni öğe > Prosedür**. Sayfada ortada blok tuvali, solda araç kutusu, sağda yan panel vardır. Yeni bir prosedürde hazır bir **prosedür çalıştığında** bloğu bulunur: altına eklediğiniz bloklar programdır. Bununla başlamayan yığınlar saklanır ama çalışmaz.

Tuvalin üstündeki araç çubuğunda **Geri al**, **Yinele**, **Yakınlaş**, **Uzaklaş**, **Sığdır**, **Düzenle** ve **Blok ara** (**Ctrl+F**) vardır. Arama bloğu adıyla bulur; Enter en iyi eşleşmeyi seçili bloğun altına ekler. Bir bloğa sağ tıklayınca **Favorilere ekle**, **Prosedürü aç** (çağrı bloğunda), **Çoğalt** ve **Devre dışı bırak** çıkar. Araç kutusu **Favoriler**'inizi ve **Son kullanılanlar**'ı tutar. **?** editörün tüm klavye kısayollarını listeler; böylece tuval fare olmadan da kullanılır.

## 2. Bloklar ve taraflar

Araç kutusu kategorilere ayrılır: Akış, Mantık, Döngüler, Matematik, Metin, Listeler, Değişkenler, Dünya, Bloklar, Varlıklar, Oyuncular, Baloncuklar, Hologramlar, Bildirimler, Harita, Eşyalar, Efektler, Hasar, Mermiler, Parçacıklar, Kamera, Sesler, Komutlar, Başarımlar, Skor tablosu, Arayüz ve istemci, Yönler ve Yapay zekâ hedefleri.

Her blok nerede çalıştığını gösterir: **S** sunucuda, **C** istemcide ya da iki tarafta. Karıştırabilirsiniz. Öbür tarafın bir bloğu geldiğinde MCEdge değerleri öbür tarafa taşıyan bir paket üretir; yan panel bu geçişleri sayar. Bir motorun üretemediği blok işaretlenir ve derleme onu üretilmeyenler arasında listeler.

## 3. Yan panel

| Sayfa | Ne gösterir |
| --- | --- |
| **Ayrıntılar > Ayarlar** | **Genel tetikleyici**, **Dönüş türü** ve **Bağımlılık denetimini atla**. |
| **Ayrıntılar > Yerel değişkenler** | Ad ve türle (sayı, mantık, metin, varlık, eşya yığını, blok durumu, yön, liste) değişken ekleyin. Yalnızca bu prosedürde yaşarlar. Genel ve oyuncu değişkenleri rayın **Değişkenler** bölümünde (Gelişmiş mod) yapılır. |
| **Ayrıntılar > Bağımlılıklar** | Blokların istediği değerler (`x`, `y`, `z`, `world`, `entity`...), tetikleyicinin sağladıkları ve bu prosedürü çalıştıran prosedür ya da alanlar. Tetikleyicinin sağlamadığı değer **sağlanmıyor** diye işaretlenir. |
| **Java** | Menü çubuğunda seçili motorun ürettiği Java, salt okunur. |

## 4. Tetikleyiciler

**Genel tetikleyici** prosedürü çalıştıran oyun olayını seçer: örneğin **Blok kırıldığında**, **Oyuncu her tikte**, **Oyuncu girdiğinde**, **Varlık öldüğünde** ya da **Mod istemcide yüklendiğinde**. Tetikleyici bloklarınızın kullandığı değerleri (oyuncu, konum, dünya) sağlar. **Yok** seçilirse prosedürü kendiliğinden hiçbir şey çalıştırmaz: öğeler ya da başka prosedürler çağırır.

Öğeler prosedürleri kendi alanlarıyla çağırır: bir eşyanın sağ tıkı, bir bloğun olayları, bir arayüzün **Açıldığında**'sı, bir düğmenin **Tıklanınca**'sı. Böyle bir alanın seçicisinde, o alan için yeni bir prosedür oluşturup açan **Yeni** düğmesi vardır. **Bağımlılıklar** sayfası alanın neler sağladığını listeler. **... prosedürünü çalıştır** blokları bir prosedürden başkasını çağırır; ona bir **Dönüş türü** verin, sonucunu da ilgili **... prosedürün verdiği ...** bloğu okur.

## 5. İstemci ve sunucu

Çoğu tetikleyici sunucuda çalışır. Birkaçı istemcide çalışır (**Mod istemcide yüklendiğinde**, istemcide dünyanın yüklenmesi ve kapanması, **Oyuncu havaya sol tıkladığında**, **Oyuncu boş elle sağ tıkladığında**) ve kod istemci için üretilir. Arayüz, baloncuk ya da hologram metni çoğunlukla istemcide çizilir; dünyayı değiştirmek ise sunucuda olmalıdır: **S** ve **C** işaretleri bunları ayırmanıza yardım eder.

## 6. Hasar ve öznitelikler

**Hasar** kategorisi hasar verir ve değiştirir. **... olarak ... hasar ver** bloğunda darbe saldırana yazılır: öldürme, ganimet ve deneyim onun olur, yaratıklar ona döner ve Diken büyüsü ona karşılık verir. Hedefe değen mermiyi **vuran** olarak verin ya da boş bırakın. Tür kendi hasar türlerinizden biri olabilir. Oyun bir darbeden sonra yarım saniye boyunca daha zayıf darbeyi saymaz; **darbe korumasını bitir** bloğu sonrakinin sayılmasını sağlar.

**Bu darbenin hasarını ... yap** prosedürü çalıştıran darbeyi değiştirir. **Varlığa saldırıldığında** ve **Varlık hasar almadan önce** tetikleyicileriyle ve canlı varlığın **Hasar aldığında** prosedüründe çalışır; başka yerde blok işaretlenir. **Varlığa saldırıldığında** miktar zırhtan öncedir. **Varlık hasar almadan önce** Forge ve Fabric'te yine zırhtan önce, NeoForge'da zırhtan sonradır.

**Varlıklar** kategorisi azami can, hareket hızı ya da kendi öznitelik öğeniz gibi öznitelikleri okur ve değiştirir. **Özniteliğini değiştir** bloğu bir ad altında miktar, temelin payını ya da toplamın payını ekler; aynı ad önceki değişikliğin yerini alır, **değişikliği kaldır** bloğu onu geri alır. Temel değerler ve değişiklikler varlıkla birlikte kaydedilir. Yeniden doğan oyuncuda değişiklikler kalmaz (Minecraft 1.16.5'te temel değerler de), bu yüzden yeniden doğunca tekrar yapın. Bir motorda olmayan özniteliği derleme listeler.

## 7. Dövüşte animasyonlar

Kendi Java ya da Blockbench modeli olan bir canlı varlık, **animasyonunu oynat** bloğuyla prosedürden animasyon oynatır. Önceki oynatılanın yerini alır, yumuşak girip çıkar. **Yerini alarak** seçiliyse hareket ettirdiği kemikler yürüme ve bekleme animasyonunu bırakır, diğerleri sürer; **ekleyerek** seçiliyse hareketi üstüne biner.

Ardına **animasyonu ... saniyeye gelince** bloğunu koyup içine hasarı, sesi ve parçacıkları yerleştir: hız ne olursa olsun görüntüyle aynı anda gelirler. Saniye, model düzenleyicide gördüğün saniyedir. Animasyon o andan önce durdurulur, yerine başkası gelir ya da varlık ölürse çalışmazlar.

Varlığın **Animasyonlar** listesindeki satırlar da yumuşak geçebilir: **Geçiş süresi** ve **Üstteki satırların yerini alır**.

## 8. Başka bir boyuta

**Varlıklar** kategorisindeki **... boyutunda ... konumuna taşı** bloğu bir varlığı Üst Dünya'da, Nether'da, End'de ya da kendi boyutunda bir yere götürür; boyutu **boyutu** bloğundaki listeden seç. Gidilecek yeri önce yükler ve varlığın kendi tick'inde de çalışabilir, örneğin bir roket yeterince yükseldiğinde. Binenler koltuklarında **birlikte gelir**, **geride kalır** ya da binenlerden birini verdiğinde **bütün araç** gider.

Oyun, oyuncular dışındaki her şeyi öteki boyutta yeniden oluşturur. Taşımadan sonraki bloklar taşıdığın varlığın yenisini kullanır. Bir değişkende başka birini sakladıysan onu **... varlığının şimdiki hâli** bloğuyla oku. Blok güvenli bir yer aramaz: zemini bilmediğin yerde yüksekten başla ya da önce **noktasındaki yüzey yüksekliği** değerini kullan.

### Mürettebatıyla havalanan roket

Varlığın yapay zekâsını kapat, binilebilir yap ve koltuk ver. Tick prosedüründe, kalkış değişkenin açıkken, **ışınla** bloğunu kendi x ve z konumuyla ve kendi y konumuna küçük bir adım ekleyerek kullan (0,25 saniyede 5 bloktur). Binenler koltuklarında kalır. Hızını ayarlamak işe yaramaz: oyun yapay zekâsı kapalı bir varlığı hızıyla hareket ettirmez. **Binenler inemesin** bloğu, yanlış yapana kadar herkesi içeride tutar.

### Kendi boyutunun zemini

- Boyutta **Zemin şekli** alanını *Düzlük ya da tepeler* yap: zemin yazdığın yükseklikte, istediğin kadar düz ya da tepeli, mağarasız olur.
- **Şekil** seçilmiş bir **Özellik** öğesi bu zemine krater, sivri kaya, kütle ya da serpilmiş blok koyar. Formun yanında ortasından kesitini görürsün; **Başka bir tane göster** sıradaki boyutu çizer. Ne sıklıkta geleceğini (kaç chunk'ta bir), hangi biyomlarda ve hangi blokların üstünde olacağını seç.
- Yalnızca yeni chunk'lara gelir: yeni bir dünya aç ya da kimsenin gitmediği bir yere git. 1.21.1'den itibaren `/place feature modun:ad` bulunduğun yere bir tane koyar.

## 9. Kamera: sarsıntı, flaş ve karartma

**Kamera** kategorisi oyuncunun gördüğünü değiştirir. Her etkinin iki bloğu var: biri tek oyuncu, biri bir yerin çevresindeki yarıçapta bulunan herkes için.

- **Görüşü sars**: güç derece cinsindendir; 1 hafif titreme, 5 patlama. Son saniyelerinde diner.
- **Ekranda flaş**: renk bir anda gelir, verilen saniyede söner.
- **Ekranı karart**: renk gelir, durur ve gider. Ekran kapalıyken oyuncuyu başka boyuta taşı: karartma orada sürer ve geçişi gizler.

Oyuncunun erişilebilirlik ayarları geçerlidir: Çarpıtma Efektleri ve Hasar Sarsıntısı sarsıntıyı azaltır, Gök Işımalarını Gizle flaşı göstermez (Minecraft 1.16.5 sürümünde yalnız ilki var).

## 10. Derleyin ve çalıştırın

Derleyip çalıştırın, sonra olayı gerçekleştirin. Bir prosedürde **Kullanımlar** onu çağıran her şeyi listeler; öğe listesi de hiçbir şeyin kullanmadığı prosedürleri gösterebilir.
