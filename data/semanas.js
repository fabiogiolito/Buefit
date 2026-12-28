/* ============================================================
   BUÉ FIT! — MENU DA SEMANA (marmitas, sopas e sumos)
   Para adicionar uma semana nova, acrescenta uma entrada com a
   chave 'AAAA-SS' (ano + nº da semana, 01-53) com três listas:
     marmitas: uma por linha (normalmente 10, mas o número pode
               variar — o site ajusta-se ao tamanho da lista).
     sopas:    as sopas da semana, no formato [ 'Nome', extra ]
               (o extra soma ao preço base de sopa em precos.js;
               0.0 = preço base).
     sumos:    os sumos da semana, mesmo formato das sopas.
               Deixa [] se não houver sumos — a secção não
               aparece no site.
   O site mostra automaticamente a semana atual (ou a mais
   recente, se a atual ainda não existir).
   Não apagues semanas antigas: são precisas para descodificar
   códigos de pedidos dessas semanas.
============================================================ */

const WEEKS = {

  '2026-33': {
    marmitas: [
      'Baião de 2, Picadinho à brasileira',
      'Arroz c/ açafrão, Brócolis, Almôndegas ao sugo',
      'Tagliatelle cremoso com tomate cherry e camarão',
      'Escondidinho de batata doce, Mozzarella, Carne picada',
      'Arroz c/ amêndoas caramelizadas, Curgetes salteadas, Frango assado',
      'Puré de abóbora, Brócolis e cenoura, Frango desfiado temperado',
      'Fusili tricolor com tomate e atum',
      'Arroz c/ salsa, Mix de repolho e cenoura, Rojões acebolados',
      'Puré de batata, Couve mineira, Frango ao molho de laranja',
      'Salada de quinoa (tomate cherry, brócolis, cogumelos e cenoura), Frango em cubos',
    ],
    sopas: [
      [ 'Sopa de Abóbora',       0.0 ],
      [ 'Sopa de Alho Francês',  0.0 ],
    ],
    sumos: [],
  },

  // ========================================================================

  '2026-34': {
    marmitas: [
      'Penne Ao Molho Branco c/ Brócolis e frango',
      'Arroz c/ salsa, Feijão verde e cenoura, Frango à parmegiana',
      'Grão de bico, Grelos refogados, Peixe ao sugo',
      'Arroz integral, Carne estufada com abóbora',
      'Cuscuz vegetariano, Beterraba, Peru acebolado',
      'Arroz c/ brócolis, Caril de frango',
      'Arroz à grega, Couve mineira, Lombinho de porco ao molho de mostarda',
      'Puré de batata, Couve-flor refogada, Peixe grelhado',
      'Batata à murro, Cogumelos e espinafre, Frango desfiado cremoso',
      'Salada de feijão frade c/ batata, agrião, tomate e cebola roxa, Bacalhau e ovos cozidos',
    ],
    sopas: [
      [ 'Caldo Verde',       0.0 ],
      [ 'Sopa de Legumes',  0.0 ],
    ],
    sumos: [],
  },

  // ========================================================================
   
 '2026-35': {
    marmitas: [
      'Penne refogado no alho, Legumes salteados, Carne Picada',
      'Batata Doce Assada, Cogumelos Salteados,Frango Grelhado',
      'Espaguete à Napolitana',
      'Arroz Branco, Cenoura, Strogonoff de Frango ',
      'Tagliatelle c/ azeite trufado, Cogumelos Portobelo',
      'Arroz c/ ervilha, Legumes salteados, Bifanas Aceboladas',
      'Purê de batata, Cenoura, Fígado Acebolado',
      'Lentilhas Refogadas, Curgetes, Frango em cubos',
      'Arroz c/ açafrão, Mix de repolho, Carne Picada',
      'Arroz Integral c/ lentilha, Salada de Pepino e hortelã, Quibe assado',
    ],
    sopas: [
      [ 'Sopa de Cenoura',       0.0 ],
      [ 'Sopa de Alho Francês',  0.0 ],
    ],
    sumos: [],
  },

  // ========================================================================
   
 '2026-36': {
    marmitas: [
      'Arroz c/ salsa, Chilli de Carne c/ Feijão Encarnado',
      'Arroz c/ cenoura,Feijão Manteiga,Frango Acebolado',
      'Bacalhau c/ Natas',
      'Penne c/ Pesto de manjericão, carne Picada ',
      'Purê de batata Doce,Cenouras e Brócolis,Frango Desfiado ',
      'Arroz Chau Chau, Mix de Repolho e Cenoura, Frango Xadrez',
      'Espaguete com Almondegas ao Sugo',
      'Cuscuz c/ Salsa,Cogumelos e Espinafre,Lombinho de Porco',
      'Quiche de Alho Francês,mix de folhas',
      'Salada de Grão de Bico: pimentos,coentros,cebola roxa, azeitona preta, Atum e Ovos cozidos',
    ],
    sopas: [
      [ 'Sopa de Abobora',       0.0 ],
      [ 'Sopa de Legumes',  0.0 ],
    ],
    sumos: [],
  },

  // ========================================================================

  '2026-37': {
    marmitas: [
      'Arroz c/ brócolis,frango desfiado c/ alho francês',
      'Panqueca à brasileira, carne picada ',
      'Baião de 2, picadinho a brasileira',
      'Cuscuz c/ amêndoas, legumes salteados,peixe ao molho de coco ',
      'Tagliatelle de espinafre c/ tomate cherry, carne picada ',
      'Purê de abóbora,couve refogada, pulled pork',
      'Arroz branco,carne de porco à portuguesa',
      'Quinoa refogada, cogumelos e espinafre, frango em cubos',
      'Massa à parisiense',
      'Arroz c/ ervilha, cenouras, bifanas aceboladas ',
    ],
    sopas: [
      [ 'Sopa de Alho Francês',       0.0 ],
      [ 'Sopa de Cenoura e Coentros',  0.0 ],
    ],
    sumos: [],
  },

  // ========================================================================

  '2026-38': {
    marmitas: [
      'Arroz com cenoura, couve mineira, frango ao molho de mostarda e mel',
      'Creme de cenoura, feijão verde e milho, frango desfiado ',
      'Arroz à grega,cenouras refogadas, frango assado',
      'Escondidinho de batata doce, mozzarella,carne picada',
      'Arroz com açafrão,brócolis,almondegas ao sugo ',
      'Cuscuz com salsa,curgetes refogadas, peixe ao molho de limão',
      'Arroz com coentros,carne estufada com abóbora',
      'Espaguete refogado, cenouras e brócolis,hambúrguer grelhado',
      'Grão de bico refogado,espinafres,tofu ao molho de soja e alho',
      'Batata gratinada, brócolis,frango desfiado ',
    ],
    sopas: [
      [ 'Sopa de Legumes ',       0.0 ],
      [ 'Sopa de Caldo verde',  0.0 ],
    ],
    sumos: [],
  },

  // ========================================================================

  '2026-39': {
    marmitas: [
      'Arroz com brócolis, caril de frango ao molho de coco',
      'Hummus de grão de bico,beterraba,carne picada ',
      'Arroz com salsa,bifinhos de peru com natas e cogumelos',
      'Espaguete a bolonhesa',
      'Abóboras assadas,grelos refogados,rojões acebolados ',
      'Penne cremoso com brócolis e parmesão, frango em cubos',
      'Arroz chau chau, cogumelos salteados,tiras de porco agridoce',
      'Arroz colorido,legumes salteados,peru grelhado',
      'Purê de batata, couve mineira,fígado acebolado',
      'Cuscuz vegetariano,couve flor refogada, lascas de peixe ',
    ],
    sopas: [
      [ 'Sopa de Ervilha ',       0.0 ],
      [ 'Sopa de Abóbora',  0.0 ],
    ],
    sumos: [],
  },

  // ========================================================================
   
  '2026-40': {
    marmitas: [
      'Arroz Branco, cenouras salteadas, strogonoff de frango',
      'Escondidinho de mandioca,carne de vitella desfiada ',
      'Arroz com açafrão,mix de repolho, carne picada',
      'Arroz com salsa, vinagrete,galinha de panela ',
      'Espaguete à carbonara',
      'Grão de bico salteado,nabiças refogadas,bacalhau desfiado',
      'Massa fusili com tomate e atum',
      'Batatas assadas com ervas, legumes salteados,peixe ao sugo',
      'Arroz com cenoura, feijão preto,frango grelhado',
      'Salada de quinoa(brócolos, milho,tomate cherry,cogumelos,frango grelhado) ',
    ],
    sopas: [
      [ 'Sopa de Legumes ',       0.0 ],
      [ 'Sopa de Cenoura',  0.0 ],
    ],
    sumos: [],
  },

    // ========================================================================
   
  '2026-41': {
    marmitas: [
      'Arroz com salsa,chilli de carne c/ feijão encarnado',
      'Arroz branco, cenouras e brócolis,fricassê de frango ',
      'Risoto de camarão,legumes salteados',
      'Penne com pesto de manjericão, carne picada',
      'purê de batata doce, cenouras e brócolis, frango desfiado ',
      'Arroz chau chau, mix de repolho e cenoura,frango xadrez',
      'Espaguete com almôndegas',
      'Cuscuz com salsa, cogumelos e espinafre,lombinho de porco',
      'Quiche de ricota e espinafre,mix de folha ',
      'Salada de Grão de bico(pimentos,cebola roxa, coentros e azeitona preta), atum e ovos cozidos ',
    ],
    sopas: [
      [ 'Sopa de Alho Francês',       0.0 ],
      [ 'Sopa de Frango',  0.0 ],
    ],
    sumos: [],
  },
   
 // ========================================================================
   
  '2026-42': {
    marmitas: [
      'Espaguete à napolitana, frango em cubos ',
      'Arroz à grega,couve mineira,coxas de frango',
      'Gnocchi à bolonhesa',
      'Bacalhau à Brás',
      'Purê de batata, salada de couve flor,hambúrguer recheado com queijo ',
      'Cuscuz colorido,beterraba,peru acebolado',
      'Batata à murro, cogumelos e espinafre, frango desfiado cremoso',
      'Arroz com cenoura, feijão manteiga, frango acebolado',
      'Arroz integral com lentilha, salada de pepino, quibe de forno ',
      'Arroz selvagem,tomate confitado,omelete de cogumelo, espinafre e queijo ',
    ],
    sopas: [
      [ 'Sopa de Abóbora',       0.0 ],
      [ 'Sopa de Tomate e Manjericão',  0.0 ],
    ],
    sumos: [],
  },

  // ↑ Duplique a semana anterior e faça alterações
  // ==============================================
      
 
  '2026-42': {
    marmitas: [
      'Arroz com brócolis, frango desfiado com alho francês ',
      'Panqueca à Brasileira com mozzarella e carne picada',
      'Baião de 2, picadinho à brasileira',
      'cuscuz com amêndoas,legumes salteados, peixe ao molho de coco ',
      'Tagliatelle de espinafre com tomate cherry,carne picada',
      'Purê de abóbora, couve refogada, pulled pork',
      'Arroz branco, carne de porco à portuguesa ',
      'Quinoa refogada,cogumelos e espinafre, frango em cubos',
      'Massa à parisiense  ',
      'Arroz com ervilha, cenouras, bifanas aceboladas ',
    ],
    sopas: [
      [ 'Sopa de Legumes ',       0.0 ],
      [ 'Sopa de Cenoura ',  0.0 ],
    ],
    sumos: [],
  },
 // ↑ Duplique a semana anterior e faça alterações
  // ==============================================
     
  '2026-43': {
    marmitas: [
      'Arroz com cenoura, legumes e  frango com mostarda e mel  ',
      'Creme de cenoura, feijão verde e milho, frango desfiado ',
      'Massa Farfalle refogada no alho com repolho, rojões ao molho  ',
      'Escondidinho de bacalhau ',
      'Arroz com açafrão, brócolis, almondegas ao sugo ',
      'Cuscuz com salsa, curgetes refogadas, peixe ao molho de limão',
      'Arroz com coentros, carne estufada com abóbora  ',
      'Espaguete refogado, cenoura e brócolis, hamburguer grelhado',
      'Arroz a grega, cenouras refogadas, frango assado ',
      'Batata gratinada, brócolis, vitela desfiada ',
    ],
    sopas: [
      [ 'Sopa de abóbora ',       0.0 ],
      [ ' Creme de milho com vitela ',  0.0 ],
    ],
    sumos: [],
  },  

  '2026-44': {
    marmitas: [
      'Arroz com brócolis e caril de frango ao molho de coco ',
      'Hummus de grão de bico, beterraba, carne picada',
      'Arroz com salsa, bifinhos de peru com natas e cogumelos',
      'Espaguete à bolonhesa ',
      'Grão de bico salteado, grelos refogados, peixe grelhado',
      'Penne Cremoso com brócolis e parmesão, frango em cubos',
      'Arroz com milho e ervilha, batatas coradas, lombinho de porco',
      'Arroz colorido, legumes salteados, linguiça toscana',
      'Purê de batata, couve mineira, fígado acebolado ',
      'Arroz integral com lentilha, couve flor gratinado, frango desfiado',
    ],
    sopas: [
      [ 'Caldo verde ',       0.0 ],
      [ 'Sopa de ervilha  ',  0.0 ],
    ],
    sumos: [],
  },

        
 
  '2026-45': {
    marmitas: [
      'Purê de batata, bócolis, frango ao molho de laranja ',
      'Massa com molho bechamel,tomate, bacon e espinafres frescos',
      'Cuscuz com bacon, curgetes,cenouras e pimentos salteados,cubos de vitella ao molho ',
      'Arroz com açafrão, mix de repolho, carne picada',
      'Batata doce assada, nabiças refogadas no alho, filetes de peixe ao sugo ',
      'Escondidinho de batata doce, mozzarella, carne picada',
      'Arroz branco,vinagrete, galinha de panela  ',
      'Tagliatelle trufada com cogumelo portobello e lascas de grana padano',
      'Arroz com coentros, feijão preto,lombinho de porco em tiras grelhadas ',
      'Salada de quinoa com  brócolis,milho,tomate cherry, cogumelos, frango grelhado',
    ],
    sopas: [
      [ 'Sopa de Tomate com manjericão',       0.0 ],
      [ 'Sopa de alho francês ',  0.0 ],
    ],
    sumos: [],
  },

    // ↑ Duplique a semana anterior e faça alterações
  // ==============================================
   
  '2026-45': {
    marmitas: [ 
      'Arroz com salsa,chilli de carne com feijão encarnado',
      'Arroz branco, cenouras ,fricassê de frango ',
      'Risoto de camarão,legumes salteados ',
      'Penne com pesto de manjericão , carne picada',
      'Purê de batata doce, cenouras e brócolis,frango desfiado ',
      'Bacalhau com natas ',
      'Espaguete com almondegas',
      'Cuscuz com salsa, cogumelos e espinafres, peru acebolado,',
      'Quiche de Ricota e espinafre, mix de folhas',
      'Salada de grão de bico (pimentos,cebola roxa,coentros e azeitona preta) atum e ovos cozidos',
    ],
    sopas: [
      [ ' Caldo de frango ',       0.0 ],
      [ 'Sopa de cenoura',  0.0 ],
    ],
    sumos: [],
  }, 

   
  '2026-47': {
    marmitas: [
      'Arroz com brócolis, frango desfiado com alho francês ',
      'Panqueca à Brasileira com mozzarella e carne picada',
      'Baião de 2, picadinho à brasileira',
      'cuscuz com amêndoas,legumes salteados, peixe ao molho de coco ',
      'Tagliatelle de espinafre com tomate cherry,frango em cubos',
      'Purê de abóbora, couve refogada, pulled pork',
      'Arroz branco, carne de porco à portuguesa ',
      'Quinoa refogada,cogumelos e espinafre, tofu grelhado ao molho de shoyo e gengibre',
      'Massa à parisiense  ',
      'Arroz com ervilha, cenouras, bifanas aceboladas ',
    ],
    sopas: [
      [ 'Sopa de Legumes ',       0.0 ],
      [ 'Sopa de Abóbora ',  0.0 ],
    ],
    sumos: [],
  },

      
  '2026-47': {
    marmitas: [
      'Arroz branco, cenouras salteadas, strogonoff de frango ',
      'Escondidinho de mandioca, mozzarella, carne de vitela desfiada',
      'Arroz colorido, batatas cozidas, hamburguer grelhado ',
      'Gnhocchi ao molho branco com frango desfiado e espinafre ',
      'Arroz integral, repolho refogado,lombo de porco ao molho de mostarda',
      'Purê de batata,cenouras e brócolis,carne picada',
      'Massa fusili com tomate cherry e atum ',
      'Ratatouille com frango ao curry',
      'Arroz com cenoura, lentilha refogada,coxa de frango assada com ervas',
      'Grão de bico refogado,espinafre salteado,bacalhau desfiado',
    ],
    sopas: [
      [ 'Creme de milho com Vitela desfiada  ',       0.0 ],
      [ 'Sopa de Ervilha com Bacon  ',  0.0 ],
    ],
    sumos: [],
  },
         
  '2026-48': {
    marmitas: [
      'Lasanha de frango ao molho branco ',
      'Hummus de grão de bico, beterraba, carne picada ',
      'Arroz com salsa, bifinhos de peru com natas e cogunelos  ',
      'Espaguete a bolonhesa ',
      'Arroz com cenoura , feijão manteiga,frango acebolado',
      'Penne ao molho napolitano(tomate e manjericão), frango em cubos ',
      'Batata à murro,cogumelos e espinafre, frango desfiado ',
      'Arroz com Brócolis,caril de frango ao molho de coco ',
      'Purê de batata, couve mineira, fígado acebolado',
      'Arroz com milho e ervilha,legumes salteados,linguiça toscana',
    ],
    sopas: [
      [ 'Sopa de Cenoura  ',       0.0 ],
      [ 'Sopa de legumes  ',  0.0 ],
    ],
    sumos: [],
  },
   
  '2026-48': {
    marmitas: [
      'Arroz à grega, legumes, frango assado',
      'Bacalhau à brás',
      'Arroz com açafrão, brócolis refogado, almondegas ao sugo',
      'Cuscuz com salsa, curgetes salteados, lombinho de porco ao molho ',
      'Arroz integral com lentilha, quibe de forno',
      'Purê de batata doce, brócolis e cenoura, carne picada ',
      'Tagliatelle cremoso com camarão, tomate, espinafre e parmesão',
      'Arroz com coentros, carne estufada com abóbora',
      'Espaguete à carbonara',
      'Salada de quinoa( brócolis, milho, tomate cherry, cogumelos, frango grelhado',
    ],
    sopas: [
      [ 'Sopa de Abóbora com coentros',       0.0 ],
      [ 'Sopa de Alho Francês ',  0.0 ],
    ],
    sumos: [],
  },

  '2026-48': {
    marmitas: [
      'Arroz com salsa, chilli de carne com feijão encarnado',
      'Arroz branco, cenouras, peixe ao molho de coco',
      'Penne com pesto de manjericão, carne picada',
      'Purê de abóbora,feijão verde refogado, frango desfiado ',
      'Massa à camponesa (chouriço em cubos, tomate cherry, ervilha e manjericão)',
      'Arroz chau chau, mix de repolho e cenoura, frango xadrez ',
      'Cuscuz colorido, cogumelos e espinafre, peru acebolado',
      'Arroz com cenoura, batata doce assada, tofu agridoce',
      'Quiche de ricota e espinafre, mix de folha',
      'Salada de grão de bico (pimentos,cebola roxa, coentros e azeitona preta) atum e ovos cozidos',
    ],
    sopas: [
      [ 'Sopa de Legumes ',       0.0 ],
      [ 'Sopa de Ervilha com bacon ',  0.0 ],
    ],
    sumos: [],
  },
   
  '2026-48': {
    marmitas: [
      'Arroz com brócolis,frango desfiado cremoso com alho francês  ',
      'Panqueca à brasileira,muzzarella,carne picada ',
      'Baião de dois, picadinho à brasileira',
      'Cuscuz com amêndoas,legumes salteados, peixe ao sugo',
      'Tagliatelle trufada com cogumelo portobello e lascas de grana padano',
      'Escondidinho de batata doce, mozzarella, carne picada  ',
      'Arroz branco, carne de porco à portuguesa ',
      'Quinoa refogada, cogumelos e espinafre, frango grelhado',
      'Arroz de tomate, grelos refogados no alho, peixe panado',
      'Arroz com ervilha, cenouras, bifanas aceboladas ',
    ],
    sopas: [
      [ 'Sopa de Espinafre ',       0.0 ],
      [ 'Sopa de Cenoura ',  0.0 ],
    ],
    sumos: [],
  },  

       // ↑ Duplique a semana anterior e faça alterações
  // ==============================================
   };

