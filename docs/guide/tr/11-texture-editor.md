# Doku editörü

Dokular, projenin `textures` klasöründeki PNG dosyalarıdır. Doku editörü onları MCEdge'den çıkmadan çizer ve değiştirir: eşyalar, bloklar, arayüzler, baloncuklar ve modeller burada kaydettiğinizi kullanır.

## 1. Oluşturun ya da açın

- **Kaynaklar > Yeni doku...** yenisini yapar: bir **Dosya adı** (küçük harf, rakam ve alt çizgi; `.png` eklenir), bir **Klasör**, bir **Boyut** ve **Başlangıç**: **Yok** boş tuval verir, bir doku seçerseniz onun kopyası düzenlenir (asıl dosya değişmez). **Animasyon** **Hareketsiz (1 kare)** ya da belirli sayıda kareli animasyonlu doku seçer. Yapay zekâ doku eklentisi kuruluysa **Tarif et** ilk sürümü sözlerinizden çizer.
- Var olan bir dokuyu değiştirmek için **Kaynaklar > Dokular**'da çift tıklayın ya da seçip **Dokuyu düzenle**'yi kullanın. Henüz kaydetmediğiniz doku listede taslak olarak görünür; devam etmek için tıklayın.
- **Kaynaklar > Doku içe aktar...** PNG dosyaları ekler, **Animasyonlu doku (.png + .mcmeta)...** bir animasyonu `.mcmeta` dosyasıyla içe aktarır.

## 2. Çizin

Araç çubuğunda **Kalem**, **Silgi**, **Doldur**, **Renk seç**, **Çizgi**, **Dikdörtgen**, **Elips** ve **Çokgen** şekilleri (**İçi dolu** ile), **Seç** ile birlikte **Kopyala**, **Kes**, **Yapıştır** ve **Seçileni sil**, **Yatay çevir** ve **Dikey çevir**, simetrik çizim için **Sol-sağ ayna** ve **Üst-alt ayna**, **Izgara**, yakınlaştırma ve **Geri al** / **Yinele** vardır. Sağ tık siler. Yan panelde **Renk**, **Opaklık**, **Palet** ve **Son kullanılan** renkler ile **Gerçek boyut**, **Slotta** ya da **Döşeli 3 × 3** **Önizleme** bulunur.

Tuval klavyeyle de kullanılır: ok tuşları piksel imlecini taşır (Shift: 4 piksel), boşluk boyar, Shift+boşluk siler. **?** tüm kısayolları listeler.

**Tuval boyutu** resmi ölçekler; **Tuvali yeniden boyutlandır** pikselleri korur ve çevresine boşluk ekler ya da keser, **Resmin konumu** bağlama noktasını seçer; **Boşlukları kırp** boş kenarları keser. **Renkleri ayarla** (**Tonu kaydır**, **Rengi gider**) seçili alana, hiçbir şey seçili değilse tüm dokuya uygulanır.

## 3. Animasyon

Animasyonlu doku, bir `.mcmeta` ile tek PNG olarak kaydedilen kare karelerden oluşan bir şerittir. **Animasyonlu yap** hareketsiz bir dokuyu animasyonlu yapar; **Kareler** onları **Yeni kare**, **Çoğalt**, **Sil** ve kareyi öne ya da sona alma düğmeleriyle listeler. **Kare süresi** tick cinsindendir, **Ara geçiş** bir kareyi sonrakine karıştırır, **Oynatma** **Döngü**, **Bir kez, son karede dur**, **Bir kez, sonra ilk kareyi göster** ya da **Git-gel (ileri, sonra geri)** seçer. **Oynat** animasyonu tuvalde gösterir; **Durdur**'a kadar çizim kilitlidir.

## 4. UV bölgeleri ve 3B boyama

Dokuyu UV'leri bilinen bir varlık modeli kullanıyorsa **UV bölgeleri** modelin her parçasını ve yüzünü (örneğin **Kafa**, **Ön**) tuvalde çerçeveler; böylece doğru alanların içine boyarsınız. Çerçeve bir kılavuzdur, PNG'ye kaydedilmez. **Üstüne çizilen model** ile bağlı modeli 3B olarak görüp seçili araçla üstüne de çizebilirsiniz; döndürmek için modelin yanında sürükleyin.

## 5. Kaydedin

**Kaydet** (**Ctrl+S**) PNG'yi yazar, **Farklı kaydet** yeni bir kopyaya ad verir. Kaydedilmemiş iş kapanacaksa editör sorar; uygulama kapanırsa kaydedilmemiş değişiklikleri geri getirir. PNG, kaydedilmemiş çizimleriniz varken diskte değişirse (örneğin bir yapay zekâ ajanı düzenlediyse) kaydetme durur; **Benim çizimimi tut** ya da **Diskten yeniden yükle** bunu çözer.
